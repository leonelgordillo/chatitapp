import { roomIdSchema, sendMessageSchema, watchControlSchema, type AckResult, type WatchState } from '@chatit/shared';
import type { FastifyInstance } from 'fastify';
import { SESSION_COOKIE, validateSession } from '../auth/sessions';
import { roomChannel, userChannel, type AppContext } from '../context';
import { toUserSummary } from '../lib/dto';
import { errorMessage, HttpError, parse } from '../lib/errors';
import { announcePresence } from '../services/friends';
import { postMessage } from '../services/messages';
import { findRoomAccess } from '../services/rooms';

/** Token bucket: allows short bursts but caps sustained message rate per connection. */
class RateLimiter {
  private tokens: number;
  private last = Date.now();

  constructor(
    private readonly capacity: number,
    private readonly refillPerSecond: number,
  ) {
    this.tokens = capacity;
  }

  take(): boolean {
    const now = Date.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.refillPerSecond);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

/** Wraps an optional ack callback so handlers can always call it. */
function ackOf<T extends object>(ack: unknown): (result: AckResult<T>) => void {
  return typeof ack === 'function' ? (ack as (result: AckResult<T>) => void) : () => {};
}

export function setupRealtime(app: FastifyInstance, ctx: AppContext) {
  const { io, presence, db, config, log } = ctx;

  // Authenticate the handshake with the same session cookie as the REST API.
  io.use(async (socket, next) => {
    try {
      const cookies = app.parseCookie(socket.request.headers.cookie ?? '');
      const session = await validateSession(db, cookies[SESSION_COOKIE], config.sessionTtlMs);
      if (!session) return next(new Error('unauthorized'));
      socket.data.user = session.user;
      next();
    } catch (error) {
      log.error({ err: error }, 'socket authentication failed');
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    const me = toUserSummary(user);
    const limiter = new RateLimiter(8, 1);
    const watchLimiter = new RateLimiter(10, 3);

    // Joins and leaves run one at a time per socket. Without this, a leave (or a
    // disconnect) that arrives while a join is still checking access would run
    // first, and the join would then leave a ghost user in the room.
    let roomOps: Promise<void> = Promise.resolve();
    const serialize = (op: () => Promise<void> | void) => {
      roomOps = roomOps.then(op).catch((error: unknown) => log.error({ err: error }, 'room operation failed'));
    };

    const leaveRoom = (roomId: string) => {
      void socket.leave(roomChannel(roomId));
      const left = presence.leaveRoom(roomId, user.id, socket.id);
      if (!left) return;
      io.to(roomChannel(roomId)).emit('room:presence', { roomId, users: presence.roomUsers(roomId), left });
      const online = presence.roomCount(roomId);
      io.emit('lobby:online', { roomId, online });
      if (online === 0) ctx.watch.onRoomEmpty(roomId);
    };

    // Handlers are attached synchronously, before any await, so no early events are dropped.
    socket.on('room:join', (payload, ack) => serialize(async () => {
      const reply = ackOf<{ users: typeof me[] }>(ack);
      try {
        const roomId = parse(roomIdSchema, payload?.roomId);
        const access = await findRoomAccess(db, roomId, user.id);
        if (!access) return reply({ ok: false, error: 'Room not found' });
        if (!access.hasAccess) return reply({ ok: false, error: 'This room is password-protected' });
        if (socket.disconnected) return;

        await socket.join(roomChannel(roomId));
        const isNew = presence.joinRoom(roomId, me, socket.id);
        const users = presence.roomUsers(roomId);
        if (isNew) {
          socket.to(roomChannel(roomId)).emit('room:presence', { roomId, users, joined: me });
          io.emit('lobby:online', { roomId, online: users.length });
        }
        reply({ ok: true, users });
      } catch (error) {
        if (!(error instanceof HttpError)) log.error({ err: error }, 'room:join failed');
        reply({ ok: false, error: errorMessage(error) });
      }
    }));

    socket.on('room:leave', (payload) => {
      const result = roomIdSchema.safeParse(payload?.roomId);
      if (result.success) serialize(() => leaveRoom(result.data));
    });

    socket.on('message:send', async (payload, ack) => {
      const reply = ackOf<{ message: Awaited<ReturnType<typeof postMessage>> }>(ack);
      try {
        if (!limiter.take()) return reply({ ok: false, error: "You're sending messages too quickly" });
        const input = parse(sendMessageSchema, payload);
        // Joining checked access; only sockets in the room may post to it.
        if (!socket.rooms.has(roomChannel(input.roomId))) return reply({ ok: false, error: 'Join the room first' });
        const message = await postMessage(ctx, user, input);
        reply({ ok: true, message });
      } catch (error) {
        if (!(error instanceof HttpError)) log.error({ err: error }, 'message:send failed');
        reply({ ok: false, error: errorMessage(error) });
      }
    });

    socket.on('watch:get', async (payload, ack) => {
      const reply = ackOf<{ state: WatchState; now: number }>(ack);
      try {
        const roomId = parse(roomIdSchema, payload?.roomId);
        if (!socket.rooms.has(roomChannel(roomId))) return reply({ ok: false, error: 'Join the room first' });
        const state = await ctx.watch.state(roomId);
        reply({ ok: true, state, now: Date.now() });
      } catch (error) {
        if (!(error instanceof HttpError)) log.error({ err: error }, 'watch:get failed');
        reply({ ok: false, error: errorMessage(error) });
      }
    });

    socket.on('watch:control', async (payload, ack) => {
      const reply = ackOf<{ state: WatchState }>(ack);
      try {
        if (!watchLimiter.take()) return reply({ ok: false, error: 'Slow down a little' });
        const roomId = parse(roomIdSchema, payload?.roomId);
        const input = parse(watchControlSchema, payload);
        if (!socket.rooms.has(roomChannel(roomId))) return reply({ ok: false, error: 'Join the room first' });
        reply({ ok: true, state: await ctx.watch.control(user, roomId, input) });
      } catch (error) {
        if (!(error instanceof HttpError)) log.error({ err: error }, 'watch:control failed');
        reply({ ok: false, error: errorMessage(error) });
      }
    });

    socket.on('typing', (payload) => {
      const result = roomIdSchema.safeParse(payload?.roomId);
      if (!result.success || !socket.rooms.has(roomChannel(result.data))) return;
      socket.to(roomChannel(result.data)).volatile.emit('room:typing', { roomId: result.data, user: me });
    });

    socket.on('disconnecting', () => {
      for (const channel of socket.rooms) {
        if (channel.startsWith('room:')) leaveRoom(channel.slice('room:'.length));
      }
    });

    socket.on('disconnect', () => {
      if (presence.disconnect(user.id, socket.id)) {
        announcePresence(ctx, user.id, false).catch((error) => log.error({ err: error }, 'presence update failed'));
      }
    });

    void socket.join(userChannel(user.id));
    if (presence.connect(user.id, socket.id)) {
      announcePresence(ctx, user.id, true).catch((error) => log.error({ err: error }, 'presence update failed'));
    }
  });
}
