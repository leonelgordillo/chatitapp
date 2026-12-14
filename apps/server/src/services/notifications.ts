import type { AppNotification, NotificationType } from '@chatit/shared';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { userChannel, type AppContext } from '../context';
import type { Db } from '../db/client';
import { notifications, rooms, users } from '../db/schema';
import { first, toUserSummary } from '../lib/dto';

interface NotifyParams {
  userId: string;
  type: NotificationType;
  actor: { id: string; username: string; avatarKey: string | null };
  room?: { id: string; topic: string };
}

/**
 * Stores a notification and pushes it to the recipient if they're online.
 * The server creates notifications. In 2019 the recipient's browser created
 * them, so anyone offline when a request arrived never got it.
 */
export async function notify(ctx: AppContext, params: NotifyParams): Promise<AppNotification> {
  const row = first(
    await ctx.db
      .insert(notifications)
      .values({
        userId: params.userId,
        type: params.type,
        actorId: params.actor.id,
        roomId: params.room?.id ?? null,
      })
      .returning(),
  );
  const notification: AppNotification = {
    id: row.id,
    type: row.type,
    actor: toUserSummary(params.actor),
    room: params.room ?? null,
    read: false,
    createdAt: row.createdAt.toISOString(),
  };
  ctx.io.to(userChannel(params.userId)).emit('notification:new', notification);
  return notification;
}

export async function listNotifications(db: Db, userId: string): Promise<AppNotification[]> {
  const rows = await db
    .select({
      notification: notifications,
      actor: { id: users.id, username: users.username, avatarKey: users.avatarKey },
      room: { id: rooms.id, topic: rooms.topic },
    })
    .from(notifications)
    .leftJoin(users, eq(users.id, notifications.actorId))
    .leftJoin(rooms, eq(rooms.id, notifications.roomId))
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt))
    .limit(50);

  return rows.map(({ notification, actor, room }) => ({
    id: notification.id,
    type: notification.type,
    actor: actor ? toUserSummary(actor) : null,
    room,
    read: notification.readAt !== null,
    createdAt: notification.createdAt.toISOString(),
  }));
}

export async function markNotificationsRead(db: Db, userId: string, id?: string) {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(eq(notifications.userId, userId), isNull(notifications.readAt), id ? eq(notifications.id, id) : undefined),
    );
}

export async function deleteNotifications(db: Db, userId: string, id?: string) {
  await db
    .delete(notifications)
    .where(and(eq(notifications.userId, userId), id ? eq(notifications.id, id) : undefined));
}
