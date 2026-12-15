import { randomUUID } from 'node:crypto';
import {
  extractYouTubeId,
  MAX_WATCH_QUEUE,
  type UserSummary,
  type WatchControl,
  type WatchState,
  type WatchVideo,
} from '@chatit/shared';
import { eq } from 'drizzle-orm';
import type { SessionUser } from '../auth/sessions';
import { roomChannel, type AppContext } from '../context';
import { rooms } from '../db/schema';
import { toUserSummary } from '../lib/dto';
import { badRequest, forbidden, notFound } from '../lib/errors';

/** Looks up a video's title (null if unknown). Tests pass a fake; the real one asks YouTube's oEmbed endpoint. */
export type VideoTitleLookup = (videoId: string) => Promise<string | null>;

export const youtubeTitle: VideoTitleLookup = async (videoId) => {
  try {
    const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return null;
    const body = (await res.json()) as { title?: unknown };
    return typeof body.title === 'string' ? body.title.slice(0, 200) : null;
  } catch {
    return null;
  }
};

interface Party {
  roomId: string;
  ownerId: string;
  videoId: string | null;
  title: string | null;
  playing: boolean;
  /** Seconds into the video at `updatedAt`. */
  position: number;
  updatedAt: number;
  control: 'owner' | 'everyone';
  queue: WatchVideo[];
  lastAction: WatchState['lastAction'];
}

/**
 * Watch parties: one shared player state per room, kept in memory. Clients
 * follow the state (correcting drift against the server's clock) and send
 * control actions, which the server applies and broadcasts. Playback pauses
 * when the last person leaves, so nobody comes back to a video that "played"
 * to an empty room.
 */
export class WatchParties {
  private readonly parties = new Map<string, Party>();

  constructor(
    private readonly ctx: AppContext,
    private readonly lookupTitle: VideoTitleLookup,
    private readonly now: () => number = Date.now,
  ) {}

  async state(roomId: string): Promise<WatchState> {
    return this.toState(await this.party(roomId));
  }

  async control(user: SessionUser, roomId: string, input: WatchControl): Promise<WatchState> {
    const party = await this.party(roomId);
    const now = this.now();
    const by = toUserSummary(user);

    if (input.action === 'ended') {
      // Every player reports the end; only the first report for the current video advances.
      if (party.videoId !== input.videoId) return this.toState(party);
      this.advance(party, now);
      return this.publish(party, by, 'next');
    }

    // Anyone can suggest a video; people can take back their own suggestions.
    const controls = this.canControl(party, user.id, input.action);
    const ownSuggestion =
      input.action === 'dequeue' && party.queue.some((video) => video.key === input.key && video.addedBy.id === user.id);
    if (!controls && input.action !== 'queue' && !ownSuggestion) {
      throw forbidden(
        input.action === 'setControl'
          ? 'Only the room owner can change who controls the video'
          : 'Only the room owner controls the video right now',
      );
    }

    // Look the title up before touching the party, so the change below applies all at
    // once and can't overwrite whatever someone else did while the lookup was running.
    let video: { videoId: string; title: string | null } | null = null;
    if (input.action === 'load' || input.action === 'queue') {
      if (input.action === 'queue' && party.queue.length >= MAX_WATCH_QUEUE) {
        throw badRequest(`The queue is full (${MAX_WATCH_QUEUE} videos)`);
      }
      const videoId = this.videoIdFrom(input.url);
      video = { videoId, title: await this.lookupTitle(videoId) };
    }

    switch (input.action) {
      case 'play':
      case 'pause':
      case 'seek':
        if (!party.videoId) throw badRequest('Pick a video first');
        party.position = input.position;
        party.updatedAt = now;
        if (input.action !== 'seek') party.playing = input.action === 'play';
        break;
      case 'load':
        Object.assign(party, { ...video, playing: true, position: 0, updatedAt: this.now() });
        break;
      case 'queue': {
        const { videoId, title } = video!;
        if (party.queue.length >= MAX_WATCH_QUEUE) throw badRequest(`The queue is full (${MAX_WATCH_QUEUE} videos)`);
        if (!party.videoId && controls) {
          // Nothing playing: start it straight away.
          Object.assign(party, { videoId, title, playing: true, position: 0, updatedAt: this.now() });
        } else {
          party.queue.push({ key: randomUUID(), videoId, title, addedBy: by });
        }
        break;
      }
      case 'dequeue':
        party.queue = party.queue.filter((video) => video.key !== input.key);
        break;
      case 'next':
        this.advance(party, now);
        break;
      case 'stop':
        Object.assign(party, { videoId: null, title: null, playing: false, position: 0, updatedAt: now });
        break;
      case 'setControl':
        party.control = input.control;
        break;
    }
    return this.publish(party, by, input.action);
  }

  /** Called when the last person leaves a room. */
  onRoomEmpty(roomId: string) {
    const party = this.parties.get(roomId);
    if (!party) return;
    if (!party.videoId && party.queue.length === 0) {
      // Nothing to come back to: don't keep idle parties in memory.
      this.parties.delete(roomId);
      return;
    }
    if (!party.playing) return;
    party.position = this.positionAt(party, this.now());
    party.updatedAt = this.now();
    party.playing = false;
  }

  private canControl(party: Party, userId: string, action: WatchControl['action']): boolean {
    if (userId === party.ownerId) return true;
    if (action === 'setControl') return false;
    if (party.control === 'everyone') return true;
    // Nobody's stuck waiting for an owner who isn't here.
    return !this.ctx.presence.roomUsers(party.roomId).some((user) => user.id === party.ownerId);
  }

  private videoIdFrom(url: string): string {
    const videoId = extractYouTubeId(url);
    if (!videoId) throw badRequest("That isn't a valid YouTube video link");
    return videoId;
  }

  private advance(party: Party, now: number) {
    const next = party.queue.shift();
    Object.assign(party, {
      videoId: next?.videoId ?? null,
      title: next?.title ?? null,
      playing: Boolean(next),
      position: 0,
      updatedAt: now,
    });
  }

  private positionAt(party: Party, now: number): number {
    return party.playing ? party.position + Math.max(0, now - party.updatedAt) / 1000 : party.position;
  }

  private publish(party: Party, by: UserSummary, action: WatchControl['action']): WatchState {
    party.lastAction = { by, action };
    const state = this.toState(party);
    this.ctx.io.to(roomChannel(party.roomId)).emit('watch:state', state);
    return state;
  }

  private toState(party: Party): WatchState {
    return {
      roomId: party.roomId,
      videoId: party.videoId,
      title: party.title,
      playing: party.playing,
      position: party.position,
      serverTime: party.updatedAt,
      control: party.control,
      queue: party.queue,
      lastAction: party.lastAction,
    };
  }

  private async party(roomId: string): Promise<Party> {
    const existing = this.parties.get(roomId);
    if (existing) return existing;
    const [room] = await this.ctx.db
      .select({ kind: rooms.kind, ownerId: rooms.ownerId, youtubeId: rooms.youtubeId })
      .from(rooms)
      .where(eq(rooms.id, roomId))
      .limit(1);
    if (!room) throw notFound('Room not found');
    if (room.kind === 'era') throw badRequest("Era rooms don't have watch parties");
    // Check again: another call may have created it while we were reading the room.
    const raced = this.parties.get(roomId);
    if (raced) return raced;
    const party: Party = {
      roomId,
      ownerId: room.ownerId,
      // YouTube rooms start with their video cued up, paused at the beginning.
      videoId: room.youtubeId,
      title: null,
      playing: false,
      position: 0,
      updatedAt: this.now(),
      control: 'owner',
      queue: [],
      lastAction: null,
    };
    this.parties.set(roomId, party);
    if (room.youtubeId) {
      void this.lookupTitle(room.youtubeId).then((title) => {
        if (party.videoId === room.youtubeId && title) party.title = title;
      });
    }
    return party;
  }
}
