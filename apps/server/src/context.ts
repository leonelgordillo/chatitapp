import type { ClientToServerEvents, ServerToClientEvents } from '@chatit/shared';
import type { FastifyBaseLogger } from 'fastify';
import type { Server } from 'socket.io';
import type { SessionUser } from './auth/sessions';
import type { Config } from './config';
import type { Db } from './db/client';
import type { Presence } from './realtime/presence';

export interface SocketData {
  user: SessionUser;
}

export type ChatServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

/** Everything route handlers, socket handlers and services need. */
export interface AppContext {
  config: Config;
  db: Db;
  io: ChatServer;
  presence: Presence;
  log: FastifyBaseLogger;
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
