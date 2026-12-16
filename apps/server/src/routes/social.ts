import { usernameInputSchema, usernameSchema, type PublicProfile } from '@chatit/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../auth/hooks';
import type { AppContext } from '../context';
import { toUserSummary } from '../lib/dto';
import { notFound, parse } from '../lib/errors';
import {
  acceptFriendRequest,
  areFriends,
  dismissFriendRequest,
  getFriendsState,
  removeFriend,
  sendFriendRequest,
} from '../services/friends';
import { deleteNotifications, listNotifications, markNotificationsRead } from '../services/notifications';
import { guideProfile, toCharacterProfile } from '../ai/bots';
import { GUIDE_KEY } from '../ai/guide';
import { listRooms } from '../services/rooms';
import { findUserByUsername } from '../services/users';

const idParams = z.object({ id: z.uuid() });

function uuidFrom(params: unknown, what: string): string {
  const result = idParams.safeParse(params);
  if (!result.success) throw notFound(`${what} not found`);
  return result.data.id;
}

export function socialRoutes(app: FastifyInstance, ctx: AppContext) {
  // Friends
  app.get('/api/friends', async (request) => getFriendsState(ctx, requireUser(request).id));

  app.post('/api/friends/requests', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request) => {
    const me = requireUser(request);
    const { username } = parse(usernameInputSchema, request.body);
    return sendFriendRequest(ctx, me, username);
  });

  app.post('/api/friends/requests/:id/accept', async (request, reply) => {
    await acceptFriendRequest(ctx, requireUser(request), uuidFrom(request.params, 'Friend request'));
    return reply.code(204).send();
  });

  app.delete('/api/friends/requests/:id', async (request, reply) => {
    await dismissFriendRequest(ctx, requireUser(request), uuidFrom(request.params, 'Friend request'));
    return reply.code(204).send();
  });

  app.delete('/api/friends/:id', async (request, reply) => {
    await removeFriend(ctx, requireUser(request), uuidFrom(request.params, 'Friend'));
    return reply.code(204).send();
  });

  // Notifications
  app.get('/api/notifications', async (request) => ({
    notifications: await listNotifications(ctx.db, requireUser(request).id),
  }));

  app.post('/api/notifications/read', async (request, reply) => {
    await markNotificationsRead(ctx.db, requireUser(request).id);
    return reply.code(204).send();
  });

  app.delete('/api/notifications', async (request, reply) => {
    await deleteNotifications(ctx.db, requireUser(request).id);
    return reply.code(204).send();
  });

  app.delete('/api/notifications/:id', async (request, reply) => {
    await deleteNotifications(ctx.db, requireUser(request).id, uuidFrom(request.params, 'Notification'));
    return reply.code(204).send();
  });

  // Public profiles
  app.get('/api/users/:username', async (request): Promise<PublicProfile> => {
    const me = requireUser(request);
    const params = z.object({ username: usernameSchema }).safeParse(request.params);
    const user = params.success ? await findUserByUsername(ctx.db, params.data.username) : null;
    if (!user) throw notFound('User not found');

    const summary = { ...toUserSummary(user), createdAt: user.createdAt.toISOString() };
    if (user.botKey === GUIDE_KEY) {
      return { user: summary, rooms: await listRooms(ctx, me.id, { lesson: true }), isFriend: false, character: guideProfile() };
    }
    if (user.botKey !== null) {
      const bot = ctx.ai.bots.get(user.botKey);
      return {
        user: summary,
        rooms: await listRooms(ctx, me.id, { castKey: user.botKey }),
        isFriend: false,
        character: bot ? toCharacterProfile(bot) : null,
      };
    }

    const isSelf = user.id === me.id;
    const showRooms = isSelf || user.showCreatedRooms;
    return {
      user: summary,
      rooms: showRooms ? await listRooms(ctx, me.id, { ownerId: user.id }) : null,
      isFriend: !isSelf && (await areFriends(ctx.db, me.id, user.id)),
      character: null,
    };
  });
}
