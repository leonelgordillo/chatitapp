import type { FriendsState } from '@chatit/shared';
import { and, desc, eq, or } from 'drizzle-orm';
import type { SessionUser } from '../auth/sessions';
import { userChannel, type AppContext } from '../context';
import type { Db } from '../db/client';
import { friendRequests, friendships, notifications, users } from '../db/schema';
import { summaryColumns, toUserSummary } from '../lib/dto';
import { badRequest, conflict, notFound } from '../lib/errors';
import { notify } from './notifications';
import { findUserByUsername } from './users';

const userColumns = summaryColumns;

export async function areFriends(db: Db, userId: string, otherId: string): Promise<boolean> {
  const [row] = await db
    .select({ userId: friendships.userId })
    .from(friendships)
    .where(and(eq(friendships.userId, userId), eq(friendships.friendId, otherId)))
    .limit(1);
  return row !== undefined;
}

export async function getFriendsState(ctx: AppContext, userId: string): Promise<FriendsState> {
  const [friendRows, incomingRows, outgoingRows] = await Promise.all([
    ctx.db
      .select(userColumns)
      .from(friendships)
      .innerJoin(users, eq(users.id, friendships.friendId))
      .where(eq(friendships.userId, userId))
      .orderBy(users.username),
    ctx.db
      .select({ id: friendRequests.id, createdAt: friendRequests.createdAt, user: userColumns })
      .from(friendRequests)
      .innerJoin(users, eq(users.id, friendRequests.fromId))
      .where(eq(friendRequests.toId, userId))
      .orderBy(desc(friendRequests.createdAt)),
    ctx.db
      .select({ id: friendRequests.id, createdAt: friendRequests.createdAt, user: userColumns })
      .from(friendRequests)
      .innerJoin(users, eq(users.id, friendRequests.toId))
      .where(eq(friendRequests.fromId, userId))
      .orderBy(desc(friendRequests.createdAt)),
  ]);

  const toRequest = (row: (typeof incomingRows)[number]) => ({
    id: row.id,
    user: toUserSummary(row.user),
    createdAt: row.createdAt.toISOString(),
  });

  return {
    friends: friendRows.map((friend) => ({ ...toUserSummary(friend), online: ctx.presence.isOnline(friend.id) })),
    incoming: incomingRows.map(toRequest),
    outgoing: outgoingRows.map(toRequest),
  };
}

export async function sendFriendRequest(ctx: AppContext, from: SessionUser, username: string) {
  const target = await findUserByUsername(ctx.db, username);
  if (!target) throw notFound(`There's no user named ${username}`);
  if (target.id === from.id) throw badRequest("You can't add yourself as a friend");
  if (target.botKey !== null) throw badRequest(`${target.username} is an AI character and can't be added as a friend`);
  if (await areFriends(ctx.db, from.id, target.id)) throw conflict(`You and ${target.username} are already friends`);

  // If they already asked us, treat this as accepting their request.
  const [reverse] = await ctx.db
    .select({ id: friendRequests.id })
    .from(friendRequests)
    .where(and(eq(friendRequests.fromId, target.id), eq(friendRequests.toId, from.id)))
    .limit(1);
  if (reverse) {
    await acceptFriendRequest(ctx, from, reverse.id);
    return { status: 'accepted' as const };
  }

  const inserted = await ctx.db
    .insert(friendRequests)
    .values({ fromId: from.id, toId: target.id })
    .onConflictDoNothing()
    .returning({ id: friendRequests.id });
  if (inserted.length === 0) throw conflict(`You already sent ${target.username} a friend request`);

  await notify(ctx, { userId: target.id, type: 'friend_request', actor: from });
  emitFriendsChanged(ctx, from.id, target.id);
  return { status: 'requested' as const };
}

/** Only the recipient can accept, and only a request that exists (2019 let anyone force-add anyone). */
export async function acceptFriendRequest(ctx: AppContext, me: SessionUser, requestId: string) {
  const [request] = await ctx.db
    .select()
    .from(friendRequests)
    .where(and(eq(friendRequests.id, requestId), eq(friendRequests.toId, me.id)))
    .limit(1);
  if (!request) throw notFound('Friend request not found');

  await ctx.db.transaction(async (tx) => {
    await tx
      .delete(friendRequests)
      .where(
        or(
          eq(friendRequests.id, request.id),
          and(eq(friendRequests.fromId, me.id), eq(friendRequests.toId, request.fromId)),
        ),
      );
    await tx
      .insert(friendships)
      .values([
        { userId: me.id, friendId: request.fromId },
        { userId: request.fromId, friendId: me.id },
      ])
      .onConflictDoNothing();
    await tx
      .delete(notifications)
      .where(
        and(
          eq(notifications.userId, me.id),
          eq(notifications.type, 'friend_request'),
          eq(notifications.actorId, request.fromId),
        ),
      );
  });

  await notify(ctx, { userId: request.fromId, type: 'friend_accepted', actor: me });
  emitFriendsChanged(ctx, me.id, request.fromId);
}

/** Declines an incoming request or cancels an outgoing one. */
export async function dismissFriendRequest(ctx: AppContext, me: SessionUser, requestId: string) {
  const [request] = await ctx.db
    .delete(friendRequests)
    .where(
      and(eq(friendRequests.id, requestId), or(eq(friendRequests.toId, me.id), eq(friendRequests.fromId, me.id))),
    )
    .returning();
  if (!request) throw notFound('Friend request not found');

  await ctx.db
    .delete(notifications)
    .where(
      and(
        eq(notifications.userId, request.toId),
        eq(notifications.type, 'friend_request'),
        eq(notifications.actorId, request.fromId),
      ),
    );
  emitFriendsChanged(ctx, request.fromId, request.toId);
}

export async function removeFriend(ctx: AppContext, me: SessionUser, friendId: string) {
  const removed = await ctx.db
    .delete(friendships)
    .where(
      or(
        and(eq(friendships.userId, me.id), eq(friendships.friendId, friendId)),
        and(eq(friendships.userId, friendId), eq(friendships.friendId, me.id)),
      ),
    )
    .returning();
  if (removed.length === 0) throw notFound("That user isn't in your friend list");
  emitFriendsChanged(ctx, me.id, friendId);
}

/** Tells a user's friends (and only their friends) that they came online or went offline. */
export async function announcePresence(ctx: AppContext, userId: string, online: boolean) {
  const rows = await ctx.db
    .select({ friendId: friendships.friendId })
    .from(friendships)
    .where(eq(friendships.userId, userId));
  for (const { friendId } of rows) {
    ctx.io.to(userChannel(friendId)).emit('friend:presence', { userId, online });
  }
}

function emitFriendsChanged(ctx: AppContext, ...userIds: string[]) {
  for (const userId of userIds) ctx.io.to(userChannel(userId)).emit('friends:changed');
}
