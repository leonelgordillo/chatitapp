import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    username: text('username').notNull(),
    email: text('email').notNull(),
    /** Null for accounts that only sign in with Google. */
    passwordHash: text('password_hash'),
    /** The Google account's stable ID ("sub"), once the user signs in with Google or connects it. */
    googleId: text('google_id'),
    avatarKey: text('avatar_key'),
    allowInvites: boolean('allow_invites').notNull().default(true),
    showCreatedRooms: boolean('show_created_rooms').notNull().default(true),
    /** Set for AI characters (e.g. "1980s:roxy"). They can't sign in, be friended or be invited. */
    botKey: text('bot_key'),
    /** Set by automatic moderation after repeated violations; the user can't post until then. */
    mutedUntil: timestamp('muted_until', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    // Case-insensitive uniqueness: "Alice" and "alice" are the same account.
    uniqueIndex('users_username_lower_idx').on(sql`lower(${t.username})`),
    uniqueIndex('users_email_lower_idx').on(sql`lower(${t.email})`),
    uniqueIndex('users_bot_key_idx').on(t.botKey),
    uniqueIndex('users_google_id_idx').on(t.googleId),
  ],
);

/** Server-side sessions. Only a SHA-256 hash of the cookie token is stored. */
export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

export const rooms = pgTable(
  'rooms',
  {
    id: text('id').primaryKey(),
    topic: text('topic').notNull(),
    kind: text('kind', { enum: ['general', 'youtube', 'era'] }).notNull().default('general'),
    youtubeId: text('youtube_id'),
    /** Era rooms: the decade (e.g. "1980s") and the keys of the AI characters in the room. */
    eraId: text('era_id'),
    eraCast: text('era_cast').array(),
    /** Era rooms only: guided rounds on the era's history, with a present-day guide. */
    lesson: boolean('lesson').notNull().default(false),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Argon2 hash; null means the room is public. Never sent to clients. */
    passwordHash: text('password_hash'),
    createdAt: createdAt(),
  },
  (t) => [index('rooms_created_idx').on(t.createdAt), index('rooms_owner_idx').on(t.ownerId)],
);

/** Who may read and post in a private room: the owner, password-verified users and invitees. */
export const roomMembers = pgTable(
  'room_members',
  {
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['owner', 'member'] }).notNull().default('member'),
    joinedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.userId] }), index('room_members_user_idx').on(t.userId)],
);

export const uploads = pgTable(
  'uploads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    storageKey: text('storage_key').notNull().unique(),
    mime: text('mime').notNull(),
    kind: text('kind', { enum: ['image', 'video'] }).notNull(),
    size: integer('size').notNull(),
    /** Description for screen readers and a credit line. Set for the era photos AI characters share. */
    alt: text('alt'),
    credit: text('credit'),
    createdAt: createdAt(),
  },
  (t) => [index('uploads_owner_idx').on(t.ownerId)],
);

/** One row per message (the 2019 schema kept a whole room's history in a single document). */
export const messages = pgTable(
  'messages',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    kind: text('kind', { enum: ['text', 'image', 'video', 'youtube'] }).notNull(),
    body: text('body').notNull().default(''),
    attachmentId: uuid('attachment_id').references(() => uploads.id, { onDelete: 'set null' }),
    youtubeId: text('youtube_id'),
    /** Removed messages keep their row (so history and moderation records line up) but lose their content. */
    removedAt: timestamp('removed_at', { withTimezone: true }),
    removedBy: text('removed_by', { enum: ['author', 'owner', 'moderation'] }),
    removedReason: text('removed_reason'),
    createdAt: createdAt(),
  },
  (t) => [index('messages_room_id_idx').on(t.roomId, t.id)],
);

export const friendRequests = pgTable(
  'friend_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    fromId: uuid('from_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    toId: uuid('to_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('friend_requests_pair_idx').on(t.fromId, t.toId),
    index('friend_requests_to_idx').on(t.toId),
    check('friend_requests_not_self', sql`${t.fromId} <> ${t.toId}`),
  ],
);

/** Friendships are stored in both directions so "my friends" is a single indexed lookup. */
export const friendships = pgTable(
  'friendships',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    friendId: uuid('friend_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.friendId] })],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type', { enum: ['friend_request', 'friend_accepted', 'room_invite'] }).notNull(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'cascade' }),
    roomId: text('room_id').references(() => rooms.id, { onDelete: 'cascade' }),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('notifications_user_idx').on(t.userId, t.createdAt)],
);

/**
 * One row per Claude call made for an AI character, used for the daily spending
 * limits and as an audit log. Costs are in millionths of a US dollar.
 */
export const aiUsage = pgTable(
  'ai_usage',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    roomId: text('room_id').references(() => rooms.id, { onDelete: 'set null' }),
    /** What the call was for: a character's reply or a moderation check. Each has its own budget. */
    purpose: text('purpose', { enum: ['reply', 'moderation'] }).notNull().default('reply'),
    botId: uuid('bot_id').references(() => users.id, { onDelete: 'set null' }),
    /** The model that produced the reply (a fallback model if the first one declined). */
    model: text('model').notNull(),
    outcome: text('outcome', { enum: ['posted', 'refused', 'truncated', 'empty', 'failed', 'reviewed'] }).notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    cacheReadTokens: integer('cache_read_tokens').notNull().default(0),
    cacheWriteTokens: integer('cache_write_tokens').notNull().default(0),
    costMicros: integer('cost_micros').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index('ai_usage_created_idx').on(t.createdAt), index('ai_usage_room_idx').on(t.roomId, t.createdAt)],
);

/**
 * Everything moderation did or was asked to do: messages blocked by the word
 * filter, removed by the AI review, a room owner or reports, and reports
 * themselves. Blocks and removals count as strikes towards an automatic mute.
 */
export const moderationEvents = pgTable(
  'moderation_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    /** Whose content it was. */
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    roomId: text('room_id').references(() => rooms.id, { onDelete: 'set null' }),
    messageId: bigint('message_id', { mode: 'number' }).references(() => messages.id, { onDelete: 'set null' }),
    /** Set for reports. */
    reporterId: uuid('reporter_id').references(() => users.id, { onDelete: 'set null' }),
    source: text('source', { enum: ['filter', 'ai', 'report', 'owner'] }).notNull(),
    action: text('action', { enum: ['blocked', 'removed', 'reported', 'muted'] }).notNull(),
    category: text('category'),
    reason: text('reason'),
    createdAt: createdAt(),
  },
  (t) => [
    index('moderation_events_user_idx').on(t.userId, t.createdAt),
    index('moderation_events_message_idx').on(t.messageId),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type RoomRow = typeof rooms.$inferSelect;
export type UploadRow = typeof uploads.$inferSelect;
