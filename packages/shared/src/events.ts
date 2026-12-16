import type { SendMessageInput } from './schemas';
import type { AppNotification, ChatMessage, LessonRound, MessageRemoval, UserSummary, WatchControl, WatchState } from './types';

/** Acknowledgement callback used by client-to-server events. */
export type AckResult<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };
export type Ack<T extends object = object> = (result: AckResult<T>) => void;

export interface ClientToServerEvents {
  'room:join': (payload: { roomId: string }, ack: Ack<{ users: UserSummary[] }>) => void;
  'room:leave': (payload: { roomId: string }) => void;
  'message:send': (payload: SendMessageInput, ack: Ack<{ message: ChatMessage }>) => void;
  'typing': (payload: { roomId: string }) => void;
  /** The room's watch party and the server's clock, for syncing. Call again now and then to correct drift. */
  'watch:get': (payload: { roomId: string }, ack: Ack<{ state: WatchState; now: number }>) => void;
  'watch:control': (payload: { roomId: string } & WatchControl, ack: Ack<{ state: WatchState }>) => void;
}

export interface RoomPresence {
  roomId: string;
  users: UserSummary[];
  joined?: UserSummary;
  left?: UserSummary;
}

/** An AI character's reply while it's being written. `text` is everything so far, not a delta. */
export interface BotStream {
  roomId: string;
  streamId: string;
  bot: UserSummary;
  text: string;
}

export interface BotStreamEnd {
  roomId: string;
  streamId: string;
  /** The saved message (already sent as message:new), or null when the reply was dropped. */
  messageId: number | null;
}

export interface MessageRemoved {
  roomId: string;
  messageId: number;
  removed: MessageRemoval;
}

export interface ServerToClientEvents {
  'message:new': (message: ChatMessage) => void;
  /** A message was deleted by its author or the room owner, or removed by moderation. */
  'message:removed': (payload: MessageRemoved) => void;
  /** Sent only to the user concerned, e.g. "Your message was removed: ...". */
  'moderation:notice': (payload: { message: string }) => void;
  'room:presence': (presence: RoomPresence) => void;
  'room:typing': (payload: { roomId: string; user: UserSummary }) => void;
  /** Online head-count for a room, for the room list. */
  'lobby:online': (payload: { roomId: string; online: number }) => void;
  /** A friend came online or went offline. Only sent to that user's friends. */
  'friend:presence': (payload: { userId: string; online: boolean }) => void;
  'friends:changed': () => void;
  'notification:new': (notification: AppNotification) => void;
  'watch:state': (state: WatchState) => void;
  'bot:stream': (payload: BotStream) => void;
  'bot:stream:end': (payload: BotStreamEnd) => void;
  /** A lesson room's round started, moved on a message, or ended (null). */
  'lesson:round': (payload: { roomId: string; round: LessonRound | null }) => void;
}
