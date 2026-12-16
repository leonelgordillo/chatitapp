import { randomUUID } from 'node:crypto';
import type { ChatMessage } from '@chatit/shared';
import { eq } from 'drizzle-orm';
import type { SessionUser } from '../auth/sessions';
import { roomChannel, type AppContext } from '../context';
import { rooms } from '../db/schema';
import { toUserSummary } from '../lib/dto';
import { listMessages, postMessage } from '../services/messages';
import type { Bot } from './bots';
import { isCredentialsError, type GenerateResult, type ReplyGenerator } from './claude';
import { findEra, type Era } from './eras';
import { EraPhotos } from './photos';
import { addresses, buildReplyParams, photoTag, tidyReply, TRANSCRIPT_MESSAGES, type Trigger } from './prompt';
import { recordUsage, spentSince, startOfUtcDay, type Outcome } from './usage';

export interface DirectorOptions {
  /** Wait a moment before replying, so a burst of messages gets one reply that sees all of them. */
  replyDelayMs: [min: number, max: number];
  /** Minimum gap between character messages in a room; mentions use the shorter one. */
  roomCooldownMs: number;
  mentionCooldownMs: number;
  /** How long a character waits before speaking up again unprompted. */
  botCooldownMs: number;
  maxRepliesPerMinute: number;
  /** Chance that a plain statement (no question, no mention) gets a reply. */
  chatterChance: number;
  /** After this much quiet following someone's message, a character says something, once. 0 turns it off. */
  lullMs: number;
  /** An unprompted reply still waiting after this long is dropped. */
  staleMs: number;
  /** How often streaming text is pushed to the room. */
  streamThrottleMs: number;
  random: () => number;
  now: () => number;
}

export const defaultDirectorOptions: DirectorOptions = {
  replyDelayMs: [1500, 3000],
  roomCooldownMs: 8000,
  mentionCooldownMs: 3000,
  botCooldownMs: 20_000,
  maxRepliesPerMinute: 6,
  chatterChance: 0.35,
  lullMs: 45_000,
  staleMs: 20_000,
  streamThrottleMs: 100,
  random: Math.random,
  now: Date.now,
};

interface RoomState {
  roomId: string;
  era: Era;
  cast: Bot[];
  pending: Trigger | null;
  pendingSince: number;
  timer: NodeJS.Timeout | null;
  lullTimer: NodeJS.Timeout | null;
  /** A person spoke since the last lull line. */
  lullArmed: boolean;
  running: Promise<void> | null;
  abort: AbortController | null;
  lastReplyAt: number;
  lastSpeaker: string | null;
  botLastSpoke: Map<string, number>;
  replyTimes: number[];
}

const PRIORITY: Record<Trigger['kind'], number> = { lull: 0, chatter: 1, question: 2, mention: 3 };
const MAX_TRACKED_ROOMS = 2000;

/**
 * Decides when the AI characters in era rooms speak: when they're addressed,
 * when someone asks a question, sometimes when people chat, and once when the
 * room goes quiet. Characters never answer each other, so they can't talk in
 * a loop. One reply per room at a time, with cooldowns and daily spending limits.
 */
export class Director {
  private readonly options: DirectorOptions;
  /** null marks a room that isn't an era room. */
  private readonly rooms = new Map<string, RoomState | null>();
  private closed = false;
  private lastCredentialsWarning = 0;
  private readonly budgetWarnings = new Set<string>();

  constructor(
    private readonly ctx: AppContext,
    private readonly generator: ReplyGenerator,
    options: Partial<DirectorOptions> = {},
  ) {
    this.options = { ...defaultDirectorOptions, ...options };
  }

  /** Called for every message posted in any room. */
  onMessage(message: ChatMessage, author: SessionUser): void {
    if (this.closed || author.botKey !== null) return;
    this.handle(message).catch((error: unknown) => this.ctx.log.error({ err: error }, 'AI director failed'));
  }

  async close(): Promise<void> {
    this.closed = true;
    const running: Promise<void>[] = [];
    for (const state of this.rooms.values()) {
      if (!state) continue;
      this.clearTimers(state);
      state.pending = null;
      state.abort?.abort();
      if (state.running) running.push(state.running);
    }
    await Promise.allSettled(running);
  }

  private async handle(message: ChatMessage) {
    const state = await this.roomState(message.roomId);
    if (!state || this.closed) return;

    state.lullArmed = true;
    this.armLull(state);

    const trigger = this.triggerFor(state, message);
    if (!trigger) return;
    if (!state.pending || PRIORITY[trigger.kind] >= PRIORITY[state.pending.kind]) {
      state.pending = trigger;
      state.pendingSince = this.options.now();
    }
    this.schedule(state);
  }

  private triggerFor(state: RoomState, message: ChatMessage): Trigger | null {
    const from = message.author?.username ?? 'someone';
    const addressed = state.cast.find((bot) => addresses(message.body, bot));
    if (addressed) return { kind: 'mention', botKey: addressed.key, from };
    if (message.body.includes('?')) return { kind: 'question', from };
    if (this.options.random() < this.options.chatterChance) return { kind: 'chatter', from };
    return null;
  }

  private async roomState(roomId: string): Promise<RoomState | null> {
    if (this.rooms.has(roomId)) return this.rooms.get(roomId) ?? null;

    const [row] = await this.ctx.db
      .select({ kind: rooms.kind, eraId: rooms.eraId, eraCast: rooms.eraCast })
      .from(rooms)
      .where(eq(rooms.id, roomId))
      .limit(1);
    const era = row?.kind === 'era' ? findEra(row.eraId) : undefined;
    const cast = (row?.eraCast ?? []).flatMap((key) => {
      const bot = this.ctx.ai.bots.get(key);
      return bot ? [bot] : [];
    });
    const state: RoomState | null =
      era && cast.length > 0
        ? {
            roomId,
            era,
            cast,
            pending: null,
            pendingSince: 0,
            timer: null,
            lullTimer: null,
            lullArmed: false,
            running: null,
            abort: null,
            lastReplyAt: 0,
            lastSpeaker: null,
            botLastSpoke: new Map(),
            replyTimes: [],
          }
        : null;

    // Another message for this room may have loaded it while we waited.
    if (!this.rooms.has(roomId)) {
      this.evictIdleRooms();
      this.rooms.set(roomId, state);
    }
    return this.rooms.get(roomId) ?? null;
  }

  private evictIdleRooms() {
    if (this.rooms.size < MAX_TRACKED_ROOMS) return;
    for (const [roomId, state] of this.rooms) {
      if (state && (state.running || state.timer || state.lullTimer || state.pending)) continue;
      this.rooms.delete(roomId);
      if (this.rooms.size < MAX_TRACKED_ROOMS / 2) break;
    }
  }

  private clearTimers(state: RoomState) {
    if (state.timer) clearTimeout(state.timer);
    if (state.lullTimer) clearTimeout(state.lullTimer);
    state.timer = null;
    state.lullTimer = null;
  }

  /** Once the room has been quiet for lullMs after someone's message, a character speaks up (once). */
  private armLull(state: RoomState) {
    if (state.lullTimer) clearTimeout(state.lullTimer);
    state.lullTimer = null;
    if (!this.options.lullMs || !state.lullArmed || this.closed) return;
    state.lullTimer = setTimeout(() => {
      state.lullTimer = null;
      if (this.closed || !state.lullArmed || state.pending || state.running || state.timer) return;
      if (this.ctx.presence.roomCount(state.roomId) === 0) return;
      state.lullArmed = false;
      state.pending = { kind: 'lull' };
      state.pendingSince = this.options.now();
      this.schedule(state);
    }, this.options.lullMs);
    state.lullTimer.unref?.();
  }

  private schedule(state: RoomState) {
    const trigger = state.pending;
    if (this.closed || !trigger || state.running || state.timer) return;
    const { options } = this;
    const now = options.now();

    const [minDelay, maxDelay] = options.replyDelayMs;
    const cooldown = trigger.kind === 'mention' ? options.mentionCooldownMs : options.roomCooldownMs;
    let readyAt = Math.max(now + minDelay + options.random() * (maxDelay - minDelay), state.lastReplyAt + cooldown);

    state.replyTimes = state.replyTimes.filter((time) => now - time < 60_000);
    const oldest = state.replyTimes[0];
    if (oldest !== undefined && state.replyTimes.length >= options.maxRepliesPerMinute) {
      readyAt = Math.max(readyAt, oldest + 60_000);
    }

    // Unprompted lines go stale; questions and mentions still deserve an answer.
    if ((trigger.kind === 'chatter' || trigger.kind === 'lull') && readyAt - state.pendingSince > options.staleMs) {
      state.pending = null;
      return;
    }

    state.timer = setTimeout(() => {
      state.timer = null;
      this.run(state);
    }, Math.max(0, readyAt - now));
    state.timer.unref?.();
  }

  private run(state: RoomState) {
    const trigger = state.pending;
    state.pending = null;
    if (!trigger || this.closed) return;
    state.running = this.reply(state, trigger)
      .catch((error: unknown) => this.ctx.log.error({ err: error, roomId: state.roomId }, 'AI reply failed'))
      .finally(() => {
        state.running = null;
        state.abort = null;
        if (this.closed) return;
        this.armLull(state);
        this.schedule(state);
      });
  }

  private pickBot(state: RoomState, trigger: Trigger, messages: ChatMessage[]): Bot | null {
    if (trigger.kind === 'mention') return state.cast.find((bot) => bot.key === trigger.botKey) ?? null;

    // A question right after a character spoke is probably for that character.
    if (trigger.kind === 'question') {
      const recent = messages.slice(-4, -1).reverse();
      const lastBot = recent.find((message) => message.author?.isBot);
      const bot = lastBot && state.cast.find((member) => member.user.id === lastBot.author?.id);
      if (bot) return bot;
    }

    const now = this.options.now();
    let candidates = state.cast.filter((bot) => bot.key !== state.lastSpeaker);
    if (candidates.length === 0) candidates = state.cast;
    if (trigger.kind !== 'question') {
      candidates = candidates.filter(
        (bot) => now - (state.botLastSpoke.get(bot.key) ?? -Infinity) >= this.options.botCooldownMs,
      );
    }
    if (candidates.length === 0) return null;
    return candidates[Math.floor(this.options.random() * candidates.length)] ?? null;
  }

  private async withinBudget(roomId: string): Promise<boolean> {
    const { dailyBudgetUsd, roomDailyBudgetUsd } = this.ctx.config.ai;
    const today = startOfUtcDay(this.options.now());
    const [total, room] = await Promise.all([
      spentSince(this.ctx.db, today, 'reply'),
      spentSince(this.ctx.db, today, 'reply', roomId),
    ]);
    const over = total >= dailyBudgetUsd * 1e6 ? 'all' : room >= roomDailyBudgetUsd * 1e6 ? roomId : null;
    if (!over) return true;

    const warning = `${today.toISOString()}:${over}`;
    if (!this.budgetWarnings.has(warning)) {
      if (this.budgetWarnings.size > 1000) this.budgetWarnings.clear();
      this.budgetWarnings.add(warning);
      this.ctx.log.warn(
        over === 'all' ? { dailyBudgetUsd } : { roomId, roomDailyBudgetUsd },
        over === 'all'
          ? "AI characters reached today's spending limit (AI_DAILY_BUDGET_USD); they're quiet until midnight UTC"
          : "AI characters reached this room's daily spending limit (AI_ROOM_DAILY_BUDGET_USD)",
      );
    }
    return false;
  }

  private async reply(state: RoomState, trigger: Trigger) {
    const { ctx, options } = this;
    if (trigger.kind === 'lull' && ctx.presence.roomCount(state.roomId) === 0) return;

    const { messages } = await listMessages(ctx.db, state.roomId, { limit: TRANSCRIPT_MESSAGES });
    const bot = this.pickBot(state, trigger, messages);
    if (!bot || !(await this.withinBudget(state.roomId)) || this.closed) return;

    // Era photos already in the recent chat, so characters don't pass the same one around twice.
    const sharedPhotos = messages.flatMap((message) => {
      const shared = message.attachment ? EraPhotos.idFromUrl(message.attachment.url) : null;
      return shared && shared.eraId === state.era.id ? [shared.photoId] : [];
    });
    const params = buildReplyParams({
      era: state.era,
      bots: ctx.ai.bots,
      bot,
      cast: state.cast,
      messages,
      trigger,
      sharedPhotos,
    });
    const roomId = state.roomId;
    const room = ctx.io.to(roomChannel(roomId));
    const streamId = randomUUID();
    const summary = toUserSummary(bot.user);
    const abort = new AbortController();
    state.abort = abort;

    // Stream the reply as it's written, a few times a second.
    let text = '';
    let shown = '';
    let flushTimer: NodeJS.Timeout | null = null;
    const flush = () => {
      flushTimer = null;
      const next = tidyReply(text, bot);
      if (next === shown) return;
      shown = next;
      room.emit('bot:stream', { roomId, streamId, bot: summary, text: next });
    };
    room.emit('bot:stream', { roomId, streamId, bot: summary, text: '' });

    let result: GenerateResult | null = null;
    try {
      result = await this.generator.generate(params, {
        signal: abort.signal,
        onText: (delta) => {
          text += delta;
          flushTimer ??= setTimeout(flush, options.streamThrottleMs);
        },
      });
    } catch (error) {
      if (!abort.signal.aborted) this.logFailure(error, roomId);
    } finally {
      if (flushTimer) clearTimeout(flushTimer);
      flushTimer = null;
      const now = options.now();
      state.lastReplyAt = now;
      state.lastSpeaker = bot.key;
      state.botLastSpoke.set(bot.key, now);
      state.replyTimes.push(now);
    }

    let messageId: number | null = null;
    if (result) {
      const body = tidyReply(result.text, bot);
      const tag = photoTag(result.text);
      const photo = tag && !sharedPhotos.includes(tag) ? ctx.ai.photos.get(state.era.id, tag) : undefined;
      const outcome: Outcome =
        result.stopReason === 'refusal'
          ? 'refused'
          : result.stopReason === 'max_tokens' || result.stopReason === 'model_context_window_exceeded'
            ? 'truncated'
            : body || photo
              ? 'posted'
              : 'empty';
      await recordUsage(ctx.db, { roomId, botId: bot.user.id, model: result.model, outcome, attempts: result.attempts });
      if (outcome === 'posted' && !this.closed) {
        flush(); // the last words, in case the throttle was still holding them
        const posted = photo
          ? await postMessage(ctx, bot.user, { kind: 'attachment', roomId, uploadId: photo.uploadId, body }, { anyUpload: true })
          : await postMessage(ctx, bot.user, { kind: 'text', roomId, body });
        messageId = posted.id;
      } else if (outcome !== 'posted') {
        ctx.log.info({ roomId, bot: bot.key, outcome }, 'AI character stayed quiet');
      }
    }
    // After message:new, so clients swap the streaming bubble for the saved message.
    room.emit('bot:stream:end', { roomId, streamId, messageId });
  }

  private logFailure(error: unknown, roomId: string) {
    if (isCredentialsError(error)) {
      const now = Date.now();
      if (now - this.lastCredentialsWarning < 10 * 60_000) return;
      this.lastCredentialsWarning = now;
      this.ctx.log.warn(
        'AI characters cannot reach Claude: no valid credentials. Run `ant auth login`, or set ANTHROPIC_API_KEY in apps/server/.env.',
      );
      return;
    }
    this.ctx.log.error({ err: error, roomId }, 'AI character reply failed');
  }
}
