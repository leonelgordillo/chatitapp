import { randomBytes } from 'node:crypto';
import { extractYouTubeId, type CreateRoomInput, type RoomSummary } from '@chatit/shared';
import { and, desc, eq } from 'drizzle-orm';
import { hashPassword, verifyPassword } from '../auth/password';
import type { SessionUser } from '../auth/sessions';
import type { AppContext } from '../context';
import type { Db } from '../db/client';
import { roomMembers, rooms, users, type RoomRow } from '../db/schema';
import { first, toUserSummary } from '../lib/dto';
import { badRequest, forbidden, isUniqueViolation, notFound } from '../lib/errors';
import { areFriends } from './friends';
import { notify } from './notifications';
import { findUserByUsername } from './users';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** 10 random base62 characters (~59 bits), generated without modulo bias. */
export function generateRoomId(length = 10): string {
  let id = '';
  while (id.length < length) {
    for (const byte of randomBytes(length * 2)) {
      if (byte >= 248) continue; // 248 = 62 * 4
      id += ALPHABET[byte % 62];
      if (id.length === length) break;
    }
  }
  return id;
}

const ownerColumns = { id: users.id, username: users.username, avatarKey: users.avatarKey };

export interface RoomAccess {
  room: RoomRow;
  owner: { id: string; username: string; avatarKey: string | null };
  hasAccess: boolean;
}

/** Loads a room and whether `userId` may read and post in it (public, or a member). */
export async function findRoomAccess(db: Db, roomId: string, userId: string): Promise<RoomAccess | null> {
  const [row] = await db
    .select({ room: rooms, owner: ownerColumns, role: roomMembers.role })
    .from(rooms)
    .innerJoin(users, eq(users.id, rooms.ownerId))
    .leftJoin(roomMembers, and(eq(roomMembers.roomId, rooms.id), eq(roomMembers.userId, userId)))
    .where(eq(rooms.id, roomId))
    .limit(1);
  if (!row) return null;
  return { room: row.room, owner: row.owner, hasAccess: row.room.passwordHash === null || row.role !== null };
}

export function toRoomSummary(ctx: AppContext, { room, owner, hasAccess }: RoomAccess): RoomSummary {
  return {
    id: room.id,
    topic: room.topic,
    kind: room.kind,
    youtubeId: room.youtubeId,
    isPrivate: room.passwordHash !== null,
    owner: toUserSummary(owner),
    createdAt: room.createdAt.toISOString(),
    online: ctx.presence.roomCount(room.id),
    hasAccess,
  };
}

export async function listRooms(ctx: AppContext, viewerId: string, ownerId?: string): Promise<RoomSummary[]> {
  const rows = await ctx.db
    .select({ room: rooms, owner: ownerColumns, role: roomMembers.role })
    .from(rooms)
    .innerJoin(users, eq(users.id, rooms.ownerId))
    .leftJoin(roomMembers, and(eq(roomMembers.roomId, rooms.id), eq(roomMembers.userId, viewerId)))
    .where(ownerId ? eq(rooms.ownerId, ownerId) : undefined)
    .orderBy(desc(rooms.createdAt))
    .limit(200);
  return rows.map((row) =>
    toRoomSummary(ctx, {
      room: row.room,
      owner: row.owner,
      hasAccess: row.room.passwordHash === null || row.role !== null,
    }),
  );
}

export async function createRoom(ctx: AppContext, owner: SessionUser, input: CreateRoomInput): Promise<RoomSummary> {
  const youtubeId = input.kind === 'youtube' ? extractYouTubeId(input.youtubeUrl ?? '') : null;
  if (input.kind === 'youtube' && !youtubeId) throw badRequest('Enter a valid YouTube video link');
  const passwordHash = input.password ? await hashPassword(input.password) : null;

  for (let attempt = 1; ; attempt++) {
    const id = generateRoomId();
    try {
      const room = await ctx.db.transaction(async (tx) => {
        const created = first(
          await tx
            .insert(rooms)
            .values({ id, topic: input.topic, kind: input.kind, youtubeId, ownerId: owner.id, passwordHash })
            .returning(),
        );
        await tx.insert(roomMembers).values({ roomId: id, userId: owner.id, role: 'owner' });
        return created;
      });
      return toRoomSummary(ctx, { room, owner, hasAccess: true });
    } catch (error) {
      if (attempt < 3 && isUniqueViolation(error)) continue; // astronomically unlikely ID collision
      throw error;
    }
  }
}

/** Grants access to a room. Private rooms check the password server-side. */
export async function joinRoom(ctx: AppContext, user: SessionUser, roomId: string, password?: string) {
  const access = await findRoomAccess(ctx.db, roomId, user.id);
  if (!access) throw notFound('Room not found');
  if (!access.hasAccess) {
    const ok = !!password && !!access.room.passwordHash && (await verifyPassword(access.room.passwordHash, password));
    if (!ok) throw forbidden('Wrong room password');
  }
  await ctx.db.insert(roomMembers).values({ roomId, userId: user.id }).onConflictDoNothing();
  return toRoomSummary(ctx, { ...access, hasAccess: true });
}

/** Invites a friend. For a private room the invite also grants access, so no password is needed. */
export async function inviteToRoom(ctx: AppContext, inviter: SessionUser, roomId: string, username: string) {
  const access = await findRoomAccess(ctx.db, roomId, inviter.id);
  if (!access) throw notFound('Room not found');
  if (!access.hasAccess) throw forbidden("You aren't a member of this room");

  const invitee = await findUserByUsername(ctx.db, username);
  if (!invitee) throw notFound(`There's no user named ${username}`);
  if (invitee.id === inviter.id) throw badRequest("You can't invite yourself");
  if (!(await areFriends(ctx.db, inviter.id, invitee.id))) throw forbidden('You can only invite friends');
  if (!invitee.allowInvites) throw forbidden(`${invitee.username} isn't accepting room invites`);

  if (access.room.passwordHash) {
    await ctx.db.insert(roomMembers).values({ roomId, userId: invitee.id }).onConflictDoNothing();
  }
  await notify(ctx, {
    userId: invitee.id,
    type: 'room_invite',
    actor: inviter,
    room: { id: access.room.id, topic: access.room.topic },
  });
}
