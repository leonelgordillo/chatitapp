import {
  createRoomSchema,
  joinRoomSchema,
  messagePageSchema,
  roomIdSchema,
  sendMessageSchema,
  startRoundSchema,
  usernameInputSchema,
} from '@chatit/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../auth/hooks';
import type { AppContext } from '../context';
import { badRequest, forbidden, notFound, parse } from '../lib/errors';
import { listMessages, postMessage } from '../services/messages';
import { createRoom, findRoomAccess, inviteToRoom, joinRoom, listRooms, toRoomSummary } from '../services/rooms';

const roomParams = z.object({ id: roomIdSchema });

function roomIdFrom(params: unknown): string {
  const result = roomParams.safeParse(params);
  if (!result.success) throw notFound('Room not found');
  return result.data.id;
}

export function roomRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/api/rooms', async (request) => {
    const me = requireUser(request);
    return { rooms: await listRooms(ctx, me.id) };
  });

  app.post('/api/rooms', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
    const me = requireUser(request);
    const input = parse(createRoomSchema, request.body);
    return reply.code(201).send({ room: await createRoom(ctx, me, input) });
  });

  /** Room details. Returned even without access, so the client can ask for the password. */
  app.get('/api/rooms/:id', async (request) => {
    const me = requireUser(request);
    const access = await findRoomAccess(ctx.db, roomIdFrom(request.params), me.id);
    if (!access) throw notFound('Room not found');
    return { room: toRoomSummary(ctx, access) };
  });

  app.post('/api/rooms/:id/join', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request) => {
    const me = requireUser(request);
    const { password } = parse(joinRoomSchema, request.body ?? {});
    return { room: await joinRoom(ctx, me, roomIdFrom(request.params), password) };
  });

  /** Message history. Password-protected rooms are enforced here, not just in the UI as in 2019. */
  app.get('/api/rooms/:id/messages', async (request) => {
    const me = requireUser(request);
    const roomId = roomIdFrom(request.params);
    const access = await findRoomAccess(ctx.db, roomId, me.id);
    if (!access) throw notFound('Room not found');
    if (!access.hasAccess) throw forbidden('This room is password-protected');
    return listMessages(ctx.db, roomId, parse(messagePageSchema, request.query));
  });

  /** REST alternative to the socket event (handy for scripts and future bots). */
  app.post('/api/rooms/:id/messages', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
    const me = requireUser(request);
    const roomId = roomIdFrom(request.params);
    const input = parse(sendMessageSchema, { ...(request.body as object), roomId });
    const access = await findRoomAccess(ctx.db, roomId, me.id);
    if (!access) throw notFound('Room not found');
    if (!access.hasAccess) throw forbidden('This room is password-protected');
    return reply.code(201).send({ message: await postMessage(ctx, me, input) });
  });

  app.post('/api/rooms/:id/invites', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
    const me = requireUser(request);
    const { username } = parse(usernameInputSchema, request.body);
    await inviteToRoom(ctx, me, roomIdFrom(request.params), username);
    return reply.code(204).send();
  });

  /** Lesson rooms: starts a guided round on one of the era's topics, or one typed in. */
  app.post('/api/rooms/:id/round', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    const me = requireUser(request);
    const roomId = roomIdFrom(request.params);
    const input = parse(startRoundSchema, request.body);
    await lessonRoomAccess(roomId, me.id);
    if (!ctx.ai.director) throw badRequest("AI characters aren't switched on for this server");
    return reply.code(201).send({ round: await ctx.ai.director.startRound(roomId, me, input) });
  });

  /** Stops the round under way, for the room's owner or whoever started it. */
  app.delete('/api/rooms/:id/round', async (request, reply) => {
    const me = requireUser(request);
    const roomId = roomIdFrom(request.params);
    await lessonRoomAccess(roomId, me.id);
    ctx.ai.director?.stopRound(roomId, me);
    return reply.code(204).send();
  });

  async function lessonRoomAccess(roomId: string, userId: string) {
    const access = await findRoomAccess(ctx.db, roomId, userId);
    if (!access) throw notFound('Room not found');
    if (!access.hasAccess) throw forbidden('This room is password-protected');
    if (access.room.kind !== 'era' || !access.room.lesson) throw badRequest("This isn't a lesson room");
  }
}
