import type { SendMessageInput } from './schemas';
import type { AppNotification, ChatMessage, UserSummary } from './types';

/** Acknowledgement callback used by client-to-server events. */
export type AckResult<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };
export type Ack<T extends object = object> = (result: AckResult<T>) => void;

export interface ClientToServerEvents {
  'room:join': (payload: { roomId: string }, ack: Ack<{ users: UserSummary[] }>) => void;
  'room:leave': (payload: { roomId: string }) => void;
  'message:send': (payload: SendMessageInput, ack: Ack<{ message: ChatMessage }>) => void;
  'typing': (payload: { roomId: string }) => void;
}

export interface RoomPresence {
  roomId: string;
  users: UserSummary[];
  joined?: UserSummary;
  left?: UserSummary;
}

export interface ServerToClientEvents {
  'message:new': (message: ChatMessage) => void;
  'room:presence': (presence: RoomPresence) => void;
  'room:typing': (payload: { roomId: string; user: UserSummary }) => void;
  /** Online head-count for a room, for the room list. */
  'lobby:online': (payload: { roomId: string; online: number }) => void;
  /** A friend came online or went offline. Only sent to that user's friends. */
  'friend:presence': (payload: { userId: string; online: boolean }) => void;
  'friends:changed': () => void;
  'notification:new': (notification: AppNotification) => void;
}
