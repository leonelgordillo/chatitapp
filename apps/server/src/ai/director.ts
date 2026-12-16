import { randomUUID } from 'node:crypto';
import type { ChatMessage, LessonRound, StartRoundInput, UserSummary } from '@chatit/shared';
import { eq } from 'drizzle-orm';
import type { SessionUser } from '../auth/sessions';
import { roomChannel, type AppContext } from '../context';
import { rooms } from '../db/schema';
import { toUserSummary } from '../lib/dto';
import { badRequest, conflict, forbidden, HttpError } from '../lib/errors';
import { listMessages, postMessage } from '../services/messages';
import type { Bot } from './bots';
import { isCredentialsError, type GenerateResult, type ReplyGenerator } from './claude';
import { findEra, type Era } from './eras';
import { findTopic } from './eras/topics';
import { eraVideoByYoutubeId, findEraVideo } from './eras/videos';
import { CONNECTION_LOST_TEXT, GUIDE_KEY, OUT_OF_BUDGET_TEXT, ROUND_TURNS, roundIntroText } from './guide';
import { EraPhotos } from './photos';
import {
  addresses,
  buildGuideParams,
  buildReplyParams,
  shareTag,
  tidyReply,
  TRANSCRIPT_MESSAGES,
  type RoundTopic,
  type Shared,
  type Trigger,
} from './prompt';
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
  /** Minimum gap between messages in a lesson room's guided round. */
  roundGapMs: number;
  /** Character messages in a guided round, before the guide wraps up. */
  roundTurns: number;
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
  roundGapMs: 4000,
  roundTurns: ROUND_TURNS,
  random: Math.random,
  now: Date.now,
};

/** A guided round under way in a lesson room. */
interface RoundState {
  topic: RoundTopic;
  startedBy: UserSummary;
  /** Character messages so far. */
  turn: number;
  turns: number;
  /** How often each character has spoken in the round, so everyone gets a say. */
  spoke: Map<string, number>;
  /** Replies in a row that failed because Claude couldn't be reached. */
  failures: number;
}

interface RoomState {
  roomId: string;
  ownerId: string;
  era: Era;
  cast: Bot[];
  /** Lesson rooms' present-day guide; null in other era rooms. */
  guide: Bot | null;
  round: RoundState | null;
  pending: Trigger | null;
  /** What the reply being written is for. */
  current: Trigger | null;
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

const PRIORITY: Record<Trigger['kind'], number> = { lull: 0, chatter: 1, round: 2, wrap: 2, question: 3, mention: 4 };
const MAX_TRACKED_ROOMS = 2000;

const toLessonRound = (round: RoundState): LessonRound => ({
  topicId: round.topic.id,
  title: round.topic.title,
  startedBy: round.startedBy,
  turn: round.turn,
  turns: round.turns,
});

/**
 * Decides when the AI characters in era rooms speak: when they're addressed,
 * when someone asks a question, sometimes when people chat, and once when the
 * room goes quiet. Characters don't answer each other, so they can't talk in a
 * loop; the exception is a lesson room's guided round, which is a fixed number
 * of messages followed by the guide's wrap-up. One reply per room at a time,
 * with cooldowns and daily spending limits.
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
    if (state.guide && addresses(message.body, state.guide)) return { kind: 'mention', botKey: GUIDE_KEY, from };
    const addressed = state.cast.find((bot) => addresses(message.body, bot));
    if (addressed) return { kind: 'mention', botKey: addressed.key, from };
    if (message.body.includes('?')) return { kind: 'question', from };
    // In a round the characters are talking anyway, and the next one sees what was said.
    if (state.round) return null;
    if (this.options.random() < this.options.chatterChance) return { kind: 'chatter', from };
    return null;
  }

  /** The guided round under way in a lesson room, if any. */
  round(roomId: string): LessonRound | null {
    const round = this.rooms.get(roomId)?.round;
    return round ? toLessonRound(round) : null;
  }

  /**
   * Starts a guided round in a lesson room: the guide introduces the topic, the
   * characters talk it over, and the guide wraps up with what happened next.
   */
  async startRound(roomId: string, user: SessionUser, input: StartRoundInput): Promise<LessonRound> {
    const state = this.closed ? null : await this.roomState(roomId);
    if (!state?.guide) throw badRequest("This isn't a lesson room");
    const topic = this.roundTopic(state.era, input);
    if (state.round) throw conflict('A round is already going');
    if (!(await this.withinBudget(roomId))) {
      throw new HttpError(429, "The characters have used up today's talking time. Come back tomorrow for more rounds.");
    }
    // Again: someone may have started one while the budget was being checked.
    if (state.round) throw conflict('A round is already going');

    const round: RoundState = { topic, startedBy: toUserSummary(user), turn: 0, turns: this.options.roundTurns, spoke: new Map(), failures: 0 };
    state.round = round;
    if (state.pending?.kind === 'chatter' || state.pending?.kind === 'lull') state.pending = null;
    this.emitRound(state);
    const intro = roundIntroText(topic.title, state.cast, topic.id ? undefined : user.username);
    try {
      await postMessage(this.ctx, state.guide.user, { kind: 'text', roomId, body: intro });
    } catch (error) {
      this.ctx.log.error({ err: error, roomId }, "couldn't post the guide's introduction to a round");
    }
    this.schedule(state);
    return toLessonRound(round);
  }

  /** Stops a round early. Only the room's owner or whoever started the round can. */
  stopRound(roomId: string, user: SessionUser): void {
    const state = this.rooms.get(roomId);
    const round = state?.round;
    if (!state || !round) return;
    if (user.id !== state.ownerId && user.id !== round.startedBy.id) {
      throw forbidden('Only the room owner or whoever started the round can stop it');
    }
    this.endRound(state);
    if (state.current?.kind === 'round' || state.current?.kind === 'wrap') state.abort?.abort();
  }

  private roundTopic(era: Era, input: StartRoundInput): RoundTopic {
    if (input.topicId !== undefined) {
      const topic = findTopic(era.id, input.topicId);
      if (!topic) throw badRequest('Pick one of the topics');
      return { id: topic.id, title: topic.title, then: topic.then, next: topic.next };
    }
    return { id: null, title: this.ctx.moderation.screenTopic(input.topic ?? ''), then: null, next: null };
  }

  private endRound(state: RoomState) {
    if (!state.round) return;
    state.round = null;
    if (state.pending?.kind === 'round' || state.pending?.kind === 'wrap') state.pending = null;
    this.emitRound(state);
  }

  private emitRound(state: RoomState) {
    this.ctx.io
      .to(roomChannel(state.roomId))
      .emit('lesson:round', { roomId: state.roomId, round: state.round ? toLessonRound(state.round) : null });
  }

  private nextRoundTrigger(round: RoundState): Trigger {
    return round.turn < round.turns
      ? { kind: 'round', topic: round.topic, turn: round.turn + 1, turns: round.turns }
      : { kind: 'wrap', topic: round.topic };
  }

  /** Ends a round early, with a note from the guide saying why. */
  private async stopRoundWithNote(state: RoomState, note: string) {
    this.endRound(state);
    if (!state.guide) return;
    try {
      await postMessage(this.ctx, state.guide.user, { kind: 'text', roomId: state.roomId, body: note });
    } catch (error) {
      this.ctx.log.error({ err: error, roomId: state.roomId }, "couldn't post the guide's note");
    }
  }

  private async roomState(roomId: string): Promise<RoomState | null> {
    if (this.rooms.has(roomId)) return this.rooms.get(roomId) ?? null;

    const [row] = await this.ctx.db
      .select({ kind: rooms.kind, ownerId: rooms.ownerId, eraId: rooms.eraId, eraCast: rooms.eraCast, lesson: rooms.lesson })
      .from(rooms)
      .where(eq(rooms.id, roomId))
      .limit(1);
    const era = row?.kind === 'era' ? findEra(row.eraId) : undefined;
    const cast = (row?.eraCast ?? []).flatMap((key) => {
      const bot = this.ctx.ai.bots.get(key);
      return bot ? [bot] : [];
    });
    const state: RoomState | null =
      row && era && cast.length > 0
        ? {
            roomId,
            ownerId: row.ownerId,
            era,
            cast,
            guide: row.lesson ? this.ctx.ai.bots.guide(era) : null,
            round: null,
            pending: null,
            current: null,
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
      if (state && (state.running || state.timer || state.lullTimer || state.pending || state.round)) continue;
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
      if (this.closed || !state.lullArmed || state.pending || state.running || state.timer || state.round) return;
      if (this.ctx.presence.roomCount(state.roomId) === 0) return;
      state.lullArmed = false;
      state.pending = { kind: 'lull' };
      state.pendingSince = this.options.now();
      this.schedule(state);
    }, this.options.lullMs);
    state.lullTimer.unref?.();
  }

  private schedule(state: RoomState) {
    if (this.closed || state.running || state.timer) return;
    // People come first; a round goes on when nobody's waiting for an answer.
    if (!state.pending && state.round) {
      state.pending = this.nextRoundTrigger(state.round);
      state.pendingSince = this.options.now();
    }
    const trigger = state.pending;
    if (!trigger) return;
    const { options } = this;
    const now = options.now();

    const [minDelay, maxDelay] = options.replyDelayMs;
    const cooldown =
      trigger.kind === 'mention'
        ? options.mentionCooldownMs
        : trigger.kind === 'round' || trigger.kind === 'wrap'
          ? options.roundGapMs
          : options.roomCooldownMs;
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
    state.current = trigger;
    state.running = this.reply(state, trigger)
      .catch((error: unknown) => this.ctx.log.error({ err: error, roomId: state.roomId }, 'AI reply failed'))
      .finally(() => {
        state.running = null;
        state.abort = null;
        state.current = null;
        if (this.closed) return;
        this.armLull(state);
        this.schedule(state);
      });
  }

  private pickBot(state: RoomState, trigger: Trigger, messages: ChatMessage[]): Bot | null {
    if (trigger.kind === 'wrap') return state.guide;
    if (trigger.kind === 'mention') {
      if (trigger.botKey === GUIDE_KEY) return state.guide;
      return state.cast.find((bot) => bot.key === trigger.botKey) ?? null;
    }
    if (trigger.kind === 'round') return this.nextInRound(state);

    // A question right after a character (or the guide) spoke is probably for them.
    if (trigger.kind === 'question') {
      const recent = messages.slice(-4, -1).reverse();
      const lastBot = recent.find((message) => message.author?.isBot);
      if (lastBot && state.guide && lastBot.author?.id === state.guide.user.id) return state.guide;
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

  /** In a round: whoever has spoken least so far, and never the same character twice running. */
  private nextInRound(state: RoomState): Bot | null {
    const round = state.round;
    if (!round) return null;
    let candidates = state.cast.filter((bot) => bot.key !== state.lastSpeaker);
    if (candidates.length === 0) candidates = state.cast;
    const fewest = Math.min(...candidates.map((bot) => round.spoke.get(bot.key) ?? 0));
    candidates = candidates.filter((bot) => (round.spoke.get(bot.key) ?? 0) === fewest);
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
    const round = trigger.kind === 'round' || trigger.kind === 'wrap' ? state.round : null;
    if (round === null && (trigger.kind === 'round' || trigger.kind === 'wrap')) return; // stopped meanwhile
    // With nobody in the room, lull lines aren't needed and rounds stop.
    if ((trigger.kind === 'lull' || round) && ctx.presence.roomCount(state.roomId) === 0) {
      if (round) this.endRound(state);
      return;
    }

    const { messages } = await listMessages(ctx.db, state.roomId, { limit: TRANSCRIPT_MESSAGES });
    const bot = this.pickBot(state, trigger, messages);
    if (!bot || this.closed) return;
    if (!(await this.withinBudget(state.roomId))) {
      if (round && state.round === round) await this.stopRoundWithNote(state, OUT_OF_BUDGET_TEXT);
      return;
    }
    if (this.closed || (round && state.round !== round)) return;
    const isGuide = bot.key === GUIDE_KEY;

    // Era photos and videos already in the recent chat, so characters don't pass the same one around twice.
    const shared: Shared = {
      photos: messages.flatMap((message) => {
        const photo = message.attachment ? EraPhotos.idFromUrl(message.attachment.url) : null;
        return photo && photo.eraId === state.era.id ? [photo.photoId] : [];
      }),
      videos: messages.flatMap((message) => {
        const video = message.kind === 'youtube' ? eraVideoByYoutubeId(message.youtubeId) : undefined;
        return video && video.eraId === state.era.id ? [video.video.id] : [];
      }),
    };
    const params = isGuide
      ? buildGuideParams({
          era: state.era,
          bots: ctx.ai.bots,
          guide: bot,
          cast: state.cast,
          messages,
          trigger,
          round: state.round?.topic ?? null,
        })
      : buildReplyParams({
          era: state.era,
          bots: ctx.ai.bots,
          bot,
          cast: state.cast,
          messages,
          trigger,
          shared,
          guide: state.guide,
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
      // A photo or video the reply shares, unless it's unknown or already been shared here. The guide doesn't share them.
      const tag = isGuide ? null : shareTag(result.text);
      const photo =
        tag?.kind === 'photo' && !shared.photos.includes(tag.id) ? ctx.ai.photos.get(state.era.id, tag.id) : undefined;
      const video =
        tag?.kind === 'video' && !shared.videos.includes(tag.id) ? findEraVideo(state.era.id, tag.id) : undefined;
      const outcome: Outcome =
        result.stopReason === 'refusal'
          ? 'refused'
          : result.stopReason === 'max_tokens' || result.stopReason === 'model_context_window_exceeded'
            ? 'truncated'
            : body || photo || video
              ? 'posted'
              : 'empty';
      await recordUsage(ctx.db, { roomId, botId: bot.user.id, model: result.model, outcome, attempts: result.attempts });
      if (outcome === 'posted' && !this.closed) {
        flush(); // the last words, in case the throttle was still holding them
        try {
          const posted = photo
            ? await postMessage(ctx, bot.user, { kind: 'attachment', roomId, uploadId: photo.uploadId, body }, { anyUpload: true })
            : video
              ? await postMessage(ctx, bot.user, {
                  kind: 'youtube',
                  roomId,
                  url: `https://www.youtube.com/watch?v=${video.youtubeId}`,
                  body,
                })
              : await postMessage(ctx, bot.user, { kind: 'text', roomId, body });
          messageId = posted.id;
        } catch (error) {
          // The word filter can turn a reply away; the room just doesn't get it.
          ctx.log.warn({ err: error, roomId, bot: bot.key }, "an AI character's reply couldn't be posted");
        }
      } else if (outcome !== 'posted') {
        ctx.log.info({ roomId, bot: bot.key, outcome }, 'AI character stayed quiet');
      }
    }
    // After message:new, so clients swap the streaming bubble for the saved message.
    room.emit('bot:stream:end', { roomId, streamId, messageId });

    // Move the round along: on to the next character, or done after the wrap-up. A reply that
    // couldn't reach Claude doesn't count as a turn, so the round tries again; after two
    // failures in a row it stops, and the guide tells the room.
    if (round && state.round === round) {
      if (!result) {
        round.failures += 1;
        if (round.failures >= 2) await this.stopRoundWithNote(state, CONNECTION_LOST_TEXT);
      } else if (trigger.kind === 'wrap') {
        this.endRound(state);
      } else {
        round.failures = 0;
        round.turn += 1;
        round.spoke.set(bot.key, (round.spoke.get(bot.key) ?? 0) + 1);
        this.emitRound(state);
      }
    }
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
