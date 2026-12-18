import type { ClientToServerEvents, ServerToClientEvents } from '@chatit/shared';
import type { FastifyBaseLogger } from 'fastify';
import type { Server } from 'socket.io';
import type { BotRegistry } from './ai/bots';
import type { Director } from './ai/director';
import type { EraPhotos } from './ai/photos';
import type { GoogleSignIn } from './auth/google';
import type { SessionUser } from './auth/sessions';
import type { Config } from './config';
import type { Db } from './db/client';
import type { Moderator } from './moderation/moderator';
import type { Presence } from './realtime/presence';
import type { WatchParties } from './realtime/watch';
import type { Storage } from './services/storage';

export interface SocketData {
  user: SessionUser;
}

export type ChatServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

export interface AiContext {
  /** Whether era rooms can be created and their characters talk. */
  enabled: boolean;
  bots: BotRegistry;
  /** Decides when characters speak; null when AI is switched off. */
  director: Director | null;
  /** Period photos characters can share. */
  photos: EraPhotos;
}

/** Everything route handlers, socket handlers and services need. */
export interface AppContext {
  config: Config;
  db: Db;
  io: ChatServer;
  presence: Presence;
  log: FastifyBaseLogger;
  ai: AiContext;
  moderation: Moderator;
  watch: WatchParties;
  /** Uploaded files. */
  storage: Storage;
  /** Sign in with Google; null when it isn't set up. */
  google: GoogleSignIn | null;
}

export const roomChannel = (roomId: string) => `room:${roomId}`;
export const userChannel = (userId: string) => `user:${userId}`;

declare module 'fastify' {
  interface FastifyInstance {
    ctx: AppContext;
  }
  interface FastifyRequest {
    user: SessionUser | null;
  }
}
