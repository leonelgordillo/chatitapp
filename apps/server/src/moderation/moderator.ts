import type { ChatMessage } from '@chatit/shared';
import { and, countDistinct, desc, eq, gte, inArray, isNull, lt } from 'drizzle-orm';
import { isCredentialsError } from '../ai/claude';
import { recordUsage, spentSince, startOfUtcDay, type Outcome } from '../ai/usage';
import type { SessionUser } from '../auth/sessions';
import { userChannel, type AppContext } from '../context';
import { messages, moderationEvents, rooms, users } from '../db/schema';
import { badRequest, HttpError, notFound } from '../lib/errors';
import { removeMessage } from '../services/messages';
import { findRoomAccess } from '../services/rooms';
import { prepareFrames, type ModerationClassifier, type Review, type RoomBatch, type TextItem } from './classifier';
import { screenText } from './filter';

export interface ModeratorOptions {
  /** How long to collect messages before sending them for review together. */
  batchDelayMs: number;
  /** Reported messages are reviewed sooner. */
  reportDelayMs: number;
  maxBatch: number;
  /** Earlier messages shown to the reviewer for context, per room. */
  contextMessages: number;
  /** Distinct reporters that remove a message without waiting for review. */
  reportThreshold: number;
  /** Strikes within the window that trigger a mute; each strike after that doubles it. */
  muteStrikes: number;
  strikeWindowMs: number;
  baseMuteMs: number;
  maxMuteMs: number;
  now: () => number;
}

const DEFAULTS: ModeratorOptions = {
  batchDelayMs: 2000,
  reportDelayMs: 200,
  maxBatch: 20,
  contextMessages: 4,
  reportThreshold: 3,
  muteStrikes: 3,
  strikeWindowMs: 24 * 60 * 60 * 1000,
  baseMuteMs: 15 * 60 * 1000,
  maxMuteMs: 24 * 60 * 60 * 1000,
  now: Date.now,
};

const CREDENTIALS_WARNING_MS = 10 * 60 * 1000;

const IMAGE_LABELS: Record<string, string> = {
  nudity: 'nudity',
  sexual: 'sexual content',
  gore: 'graphic content',
  hate: 'hateful content',
  violence: 'violent content',
  self_harm: 'self-harm content',
};

interface Queued extends TextItem {
  roomId: string;
  authorId: string;
}

function minutesLabel(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.ceil(minutes / 60);
  return `${hours} hour${hours === 1 ? '' : 's'}`;
}

/**
 * Keeps rooms clean in three layers:
 * 1. A word filter on every message, room topic and username: slurs are blocked
 *    and vulgar words masked. Free and instant.
 * 2. When Claude is available, every image is checked before it's stored, and
 *    text messages are reviewed in small batches just after they're posted;
 *    clear violations are removed for everyone.
 * 3. Anyone can report a message: it's reviewed straight away, and enough
 *    separate reports remove it.
 * Blocks and removals are strikes; repeated strikes mute the author for a while.
 */
export class Moderator {
  private readonly options: ModeratorOptions;
  private queue: Queued[] = [];
  private timer: NodeJS.Timeout | null = null;
  private timerDue = 0;
  private draining: Promise<void> | null = null;
  private readonly controller = new AbortController();
  private closed = false;
  private budgetWarnedDay = 0;
  private lastCredentialsWarning = 0;

  constructor(
    private readonly ctx: AppContext,
    private readonly classifier: ModerationClassifier | null,
    options: Partial<ModeratorOptions> = {},
  ) {
    this.options = { ...DEFAULTS, ...options };
  }

  /** Whether Claude checks messages and images (the word filter always runs). */
  get aiEnabled(): boolean {
    return this.classifier !== null;
  }

  /** Turns away muted users. */
  async assertCanPost(user: SessionUser) {
    if (user.botKey !== null) return;
    const [row] = await this.ctx.db.select({ mutedUntil: users.mutedUntil }).from(users).where(eq(users.id, user.id)).limit(1);
    const left = (row?.mutedUntil?.getTime() ?? 0) - this.options.now();
    if (left > 0) {
      throw new HttpError(403, `You're muted for ${minutesLabel(left)} after repeated rule violations`);
    }
  }

  /** Runs a message body through the word filter: slurs are refused (a strike), vulgar words masked. */
  async screenMessage(author: SessionUser, roomId: string, body: string): Promise<string> {
    const result = screenText(body);
    if (result.verdict !== 'blocked') return result.text;
    if (author.botKey === null) {
      await this.strike(author.id, { roomId, source: 'filter', action: 'blocked', category: 'hate', reason: 'Slur' });
    }
    throw new HttpError(422, "That message wasn't sent: it contains a slur");
  }

  /** Room topics: slurs are refused, vulgar words masked. */
  screenTopic(topic: string): string {
    const result = screenText(topic);
    if (result.verdict === 'blocked') throw badRequest("That topic isn't allowed");
    return result.text;
  }

  /** Queues a just-posted message for review. */
  onPosted(message: ChatMessage, author: SessionUser) {
    if (!this.classifier || this.closed || author.botKey !== null) return;
    if (!/\p{L}/u.test(message.body)) return;
    this.enqueue(
      { id: message.id, roomId: message.roomId, authorId: author.id, author: author.username, text: message.body, reported: false },
      this.options.batchDelayMs,
    );
  }

  /**
   * Checks an image before it's stored. Rejects it when Claude says it can't be
   * posted, or declines to look at it. Lets it through when moderation is off
   * or today's moderation budget is spent.
   */
  async checkImage(uploader: SessionUser | { id: string; botKey: string | null }, buffer: Buffer) {
    if (!this.classifier || uploader.botKey !== null) return;
    if (!(await this.withinBudget())) return;

    let review: Review<{ allowed: boolean; category: string; reason: string }>;
    try {
      const frames = await prepareFrames(buffer);
      review = await this.classifier.reviewImage(frames, this.controller.signal);
    } catch (error) {
      this.logFailure(error, 'image check failed');
      throw new HttpError(503, "We couldn't check that image just now. Try again in a moment.");
    }
    const verdict = review.result;
    await this.record(review, null, verdict ? 'reviewed' : review.stopReason === 'refusal' ? 'refused' : 'failed');

    if (verdict?.allowed) return;
    if (!verdict && review.stopReason !== 'refusal') {
      throw new HttpError(503, "We couldn't check that image just now. Try again in a moment.");
    }
    // A refusal from every model means the image itself is the problem.
    const category = verdict?.category ?? 'refused';
    await this.strike(uploader.id, { source: 'ai', action: 'blocked', category, reason: verdict?.reason ?? null });
    const label = IMAGE_LABELS[category];
    throw new HttpError(422, label ? `That image can't be posted: it looks like it contains ${label}` : "That image can't be posted");
  }

  /** A user reports a message they can see. */
  async report(reporter: SessionUser, messageId: number, reason: string | undefined) {
    const [row] = await this.ctx.db
      .select({ message: messages, author: users.username })
      .from(messages)
      .leftJoin(users, eq(users.id, messages.authorId))
      .where(eq(messages.id, messageId))
      .limit(1);
    if (!row) throw notFound('Message not found');
    const { message } = row;
    const access = await findRoomAccess(this.ctx.db, message.roomId, reporter.id);
    if (!access?.hasAccess) throw notFound('Message not found');
    if (message.authorId === reporter.id) throw badRequest("You can't report your own message");
    if (message.removedAt) return;

    const [already] = await this.ctx.db
      .select({ id: moderationEvents.id })
      .from(moderationEvents)
      .where(
        and(
          eq(moderationEvents.messageId, messageId),
          eq(moderationEvents.reporterId, reporter.id),
          eq(moderationEvents.action, 'reported'),
        ),
      )
      .limit(1);
    if (already) return;

    await this.ctx.db.insert(moderationEvents).values({
      userId: message.authorId,
      roomId: message.roomId,
      messageId,
      reporterId: reporter.id,
      source: 'report',
      action: 'reported',
      reason: reason || null,
    });

    const [tally] = await this.ctx.db
      .select({ n: countDistinct(moderationEvents.reporterId) })
      .from(moderationEvents)
      .where(and(eq(moderationEvents.messageId, messageId), eq(moderationEvents.action, 'reported')));
    if ((tally?.n ?? 0) >= this.options.reportThreshold) {
      await this.removeForViolation(messageId, {
        source: 'report',
        category: 'reported',
        reason: 'Reported by several people in the room',
      });
      return;
    }

    if (this.classifier && /\p{L}/u.test(message.body) && !this.closed) {
      this.enqueue(
        {
          id: messageId,
          roomId: message.roomId,
          authorId: message.authorId ?? '',
          author: row.author ?? 'deleted user',
          text: message.body,
          reported: true,
        },
        this.options.reportDelayMs,
      );
    }
  }

  /** Room owners removing messages is logged, but isn't a strike (owners could abuse it). */
  async recordOwnerRemoval(owner: SessionUser, messageId: number, roomId: string, authorId: string | null) {
    await this.ctx.db.insert(moderationEvents).values({
      userId: authorId,
      roomId,
      messageId,
      reporterId: owner.id,
      source: 'owner',
      action: 'removed',
    });
  }

  /** Stops reviewing; waits for a review in progress to finish or abort. */
  async close() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.queue = [];
    this.controller.abort();
    await this.draining;
  }

  private enqueue(item: Queued, delayMs: number) {
    if (this.queue.some((queued) => queued.id === item.id)) {
      if (item.reported) this.queue = this.queue.map((queued) => (queued.id === item.id ? { ...queued, reported: true } : queued));
    } else {
      this.queue.push(item);
    }
    this.schedule(delayMs);
  }

  private schedule(delayMs: number) {
    if (this.closed) return;
    const due = this.options.now() + delayMs;
    if (this.timer && this.timerDue <= due) return;
    if (this.timer) clearTimeout(this.timer);
    this.timerDue = due;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.drain();
    }, delayMs);
    this.timer.unref?.();
  }

  private drain() {
    if (this.draining) return;
    this.draining = (async () => {
      while (this.queue.length > 0 && !this.closed) {
        const batch = this.queue.splice(0, this.options.maxBatch);
        try {
          await this.review(batch);
        } catch (error) {
          this.logFailure(error, 'message review failed');
        }
      }
    })().finally(() => {
      this.draining = null;
      if (this.queue.length > 0 && !this.closed) this.schedule(this.options.batchDelayMs);
    });
  }

  private async review(batch: Queued[]) {
    const classifier = this.classifier;
    if (!classifier || !(await this.withinBudget())) return;

    // Skip anything removed while it waited.
    const live = new Set(
      (
        await this.ctx.db
          .select({ id: messages.id })
          .from(messages)
          .where(and(inArray(messages.id, batch.map((item) => item.id)), isNull(messages.removedAt)))
      ).map((row) => row.id),
    );
    const items = batch.filter((item) => live.has(item.id));
    if (items.length === 0) return;

    const batches = await this.roomBatches(items);
    const review = await classifier.reviewText(batches, this.controller.signal);
    const roomIds = new Set(items.map((item) => item.roomId));
    await this.record(review, roomIds.size === 1 ? items[0]!.roomId : null, review.result ? 'reviewed' : review.stopReason === 'refusal' ? 'refused' : 'failed');
    if (!review.result) {
      this.ctx.log.warn({ stopReason: review.stopReason, messageIds: items.map((item) => item.id) }, 'message review did not finish');
      return;
    }

    const byId = new Map(items.map((item) => [item.id, item]));
    for (const violation of review.result) {
      if (!byId.has(violation.id)) continue;
      await this.removeForViolation(violation.id, { source: 'ai', category: violation.category, reason: violation.reason });
    }
  }

  private async roomBatches(items: Queued[]): Promise<RoomBatch[]> {
    const byRoom = new Map<string, Queued[]>();
    for (const item of items) byRoom.set(item.roomId, [...(byRoom.get(item.roomId) ?? []), item]);

    return Promise.all(
      [...byRoom].map(async ([roomId, roomItems]) => {
        const firstId = Math.min(...roomItems.map((item) => item.id));
        const [room] = await this.ctx.db.select({ topic: rooms.topic }).from(rooms).where(eq(rooms.id, roomId)).limit(1);
        const earlier = await this.ctx.db
          .select({ body: messages.body, author: users.username })
          .from(messages)
          .leftJoin(users, eq(users.id, messages.authorId))
          .where(and(eq(messages.roomId, roomId), lt(messages.id, firstId), isNull(messages.removedAt)))
          .orderBy(desc(messages.id))
          .limit(this.options.contextMessages);
        return {
          topic: room?.topic ?? '',
          context: earlier
            .reverse()
            .filter((line) => line.body)
            .map((line) => ({ author: line.author ?? 'deleted user', text: line.body })),
          items: roomItems.map(({ id, author, text, reported }) => ({ id, author, text, reported })),
        };
      }),
    );
  }

  private async removeForViolation(
    messageId: number,
    violation: { source: 'ai' | 'report'; category: string; reason: string },
  ) {
    const removed = await removeMessage(this.ctx, messageId, { by: 'moderation', reason: violation.reason });
    if (!removed?.authorId) return;
    const [author] = await this.ctx.db.select({ botKey: users.botKey }).from(users).where(eq(users.id, removed.authorId)).limit(1);
    if (!author || author.botKey !== null) return;
    this.notify(removed.authorId, `Your message was removed: ${violation.reason}`);
    await this.strike(removed.authorId, {
      roomId: removed.roomId,
      messageId,
      source: violation.source,
      action: 'removed',
      category: violation.category,
      reason: violation.reason,
    });
  }

  /** Records a block or removal and mutes the user once they have too many. */
  private async strike(
    userId: string,
    event: {
      roomId?: string;
      messageId?: number;
      source: 'filter' | 'ai' | 'report';
      action: 'blocked' | 'removed';
      category: string | null;
      reason: string | null;
    },
  ) {
    const { db } = this.ctx;
    await db.insert(moderationEvents).values({ userId, ...event });
    const since = new Date(this.options.now() - this.options.strikeWindowMs);
    const strikes = await db
      .select({ id: moderationEvents.id })
      .from(moderationEvents)
      .where(
        and(
          eq(moderationEvents.userId, userId),
          gte(moderationEvents.createdAt, since),
          inArray(moderationEvents.action, ['blocked', 'removed']),
          inArray(moderationEvents.source, ['filter', 'ai', 'report']),
        ),
      );
    const over = strikes.length - this.options.muteStrikes;
    if (over < 0) return;

    const muteMs = Math.min(this.options.maxMuteMs, this.options.baseMuteMs * 2 ** over);
    const until = new Date(this.options.now() + muteMs);
    await db.update(users).set({ mutedUntil: until }).where(eq(users.id, userId));
    await db.insert(moderationEvents).values({
      userId,
      roomId: event.roomId,
      source: event.source,
      action: 'muted',
      reason: `${strikes.length} strikes`,
    });
    this.notify(userId, `You're muted for ${minutesLabel(muteMs)} after repeated rule violations`);
  }

  private notify(userId: string, message: string) {
    this.ctx.io.to(userChannel(userId)).emit('moderation:notice', { message });
  }

  private async record(review: Review<unknown>, roomId: string | null, outcome: Outcome) {
    await recordUsage(this.ctx.db, { purpose: 'moderation', roomId, model: review.model, outcome, attempts: review.attempts });
  }

  private async withinBudget(): Promise<boolean> {
    const today = startOfUtcDay(this.options.now());
    const spent = await spentSince(this.ctx.db, today, 'moderation');
    if (spent < this.ctx.config.moderation.dailyBudgetUsd * 1e6) return true;
    if (this.budgetWarnedDay !== today.getTime()) {
      this.budgetWarnedDay = today.getTime();
      this.ctx.log.warn(
        { dailyBudgetUsd: this.ctx.config.moderation.dailyBudgetUsd },
        "today's moderation budget is spent: only the word filter runs until midnight UTC",
      );
    }
    return false;
  }

  private logFailure(error: unknown, message: string) {
    if (this.closed && this.controller.signal.aborted) return;
    if (isCredentialsError(error)) {
      const now = this.options.now();
      if (now - this.lastCredentialsWarning < CREDENTIALS_WARNING_MS) return;
      this.lastCredentialsWarning = now;
      this.ctx.log.warn('moderation has no working Claude credentials: run `ant auth login` or set ANTHROPIC_API_KEY');
      return;
    }
    this.ctx.log.error({ err: error }, message);
  }
}
