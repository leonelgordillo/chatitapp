import { randomBytes } from 'node:crypto';
import { extractYouTubeId, type CreateRoomInput, type RoomSummary } from '@chatit/shared';
import { and, arrayContains, desc, eq } from 'drizzle-orm';
import { toRoomEra, type Bot } from '../ai/bots';
import { findEra, personaKey } from '../ai/eras';
import { welcomeText } from '../ai/guide';
import { hashPassword, verifyPassword } from '../auth/password';
import type { SessionUser } from '../auth/sessions';
import type { AppContext } from '../context';
import type { Db } from '../db/client';
import { roomMembers, rooms, users, type RoomRow } from '../db/schema';
import { first, summaryColumns, toUserSummary, type SummarySource } from '../lib/dto';
import { badRequest, forbidden, isUniqueViolation, notFound } from '../lib/errors';
import { areFriends } from './friends';
import { postMessage } from './messages';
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

const ownerColumns = summaryColumns;

export interface RoomAccess {
  room: RoomRow;
  owner: SummarySource;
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
    era:
      room.kind === 'era' && room.eraId
        ? toRoomEra(
            ctx.ai.bots,
            room.eraId,
            room.eraCast ?? [],
            room.lesson ? { round: ctx.ai.director?.round(room.id) ?? null } : null,
          )
        : null,
    isPrivate: room.passwordHash !== null,
    owner: toUserSummary(owner),
    createdAt: room.createdAt.toISOString(),
    online: ctx.presence.roomCount(room.id),
    hasAccess,
  };
}

/** Lists rooms, optionally only those owned by a user, with a given AI character in the cast, or lesson rooms. */
export async function listRooms(
  ctx: AppContext,
  viewerId: string,
  filter: { ownerId?: string; castKey?: string; lesson?: boolean } = {},
): Promise<RoomSummary[]> {
  const rows = await ctx.db
    .select({ room: rooms, owner: ownerColumns, role: roomMembers.role })
    .from(rooms)
    .innerJoin(users, eq(users.id, rooms.ownerId))
    .leftJoin(roomMembers, and(eq(roomMembers.roomId, rooms.id), eq(roomMembers.userId, viewerId)))
    .where(
      and(
        filter.ownerId ? eq(rooms.ownerId, filter.ownerId) : undefined,
        filter.castKey ? arrayContains(rooms.eraCast, [filter.castKey]) : undefined,
        filter.lesson ? eq(rooms.lesson, true) : undefined,
      ),
    )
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
  const era = input.kind === 'era' ? eraCastFor(ctx, input) : null;
  const passwordHash = input.password ? await hashPassword(input.password) : null;
  const topic = ctx.moderation.screenTopic(input.topic);
  const values = {
    topic,
    kind: input.kind,
    youtubeId,
    eraId: era?.eraId ?? null,
    eraCast: era?.eraCast ?? null,
    lesson: era?.guide != null,
    ownerId: owner.id,
    passwordHash,
  };

  const room = await insertRoom(ctx, owner, values);
  if (era?.guide) {
    const body = welcomeText(era.era, era.cast, era.guide);
    try {
      await postMessage(ctx, era.guide.user, { kind: 'text', roomId: room.id, body });
    } catch (error) {
      ctx.log.error({ err: error, roomId: room.id }, "couldn't post the guide's welcome");
    }
  }
  return toRoomSummary(ctx, { room, owner, hasAccess: true });
}

async function insertRoom(ctx: AppContext, owner: SessionUser, values: Omit<typeof rooms.$inferInsert, 'id'>): Promise<RoomRow> {
  for (let attempt = 1; ; attempt++) {
    const id = generateRoomId();
    try {
      return await ctx.db.transaction(async (tx) => {
        const created = first(await tx.insert(rooms).values({ id, ...values }).returning());
        await tx.insert(roomMembers).values({ roomId: id, userId: owner.id, role: 'owner' });
        return created;
      });
    } catch (error) {
      if (attempt < 3 && isUniqueViolation(error)) continue; // astronomically unlikely ID collision
      throw error;
    }
  }
}

/** Checks an era room's decade and characters (and its guide, for a lesson room), returning what to store. */
function eraCastFor(ctx: AppContext, input: CreateRoomInput) {
  if (!ctx.ai.enabled) throw badRequest("AI characters aren't switched on for this server");
  const era = findEra(input.eraId);
  if (!era) throw badRequest('Pick a decade');
  const cast = (input.cast ?? []).map((id) => {
    const persona = era.personas.find((p) => p.id === id);
    const bot = persona && ctx.ai.bots.get(personaKey(era, persona));
    if (!bot) throw badRequest(`Pick characters from ${era.label}`);
    return bot;
  });
  let guide: Bot | null = null;
  if (input.lesson) {
    guide = ctx.ai.bots.guide(era);
    if (!guide) throw badRequest("Lesson rooms aren't available right now");
  }
  return { era, eraId: era.id, eraCast: cast.map((bot) => bot.key), cast, guide };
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
  if (invitee.botKey !== null) throw badRequest("AI characters live in their rooms and can't be invited");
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
