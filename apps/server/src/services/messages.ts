import fs from 'node:fs/promises';
import path from 'node:path';
import {
  extractYouTubeId,
  type ChatMessage,
  type MessagePage,
  type MessageRemoval,
  type SendMessageInput,
} from '@chatit/shared';
import { and, count, desc, eq, isNull, lt } from 'drizzle-orm';
import type { SessionUser } from '../auth/sessions';
import { roomChannel, type AppContext } from '../context';
import type { Db } from '../db/client';
import { messages, rooms, uploads, users } from '../db/schema';
import { first, mediaUrl, summaryColumns, toUserSummary, type SummarySource } from '../lib/dto';
import { badRequest, forbidden, notFound } from '../lib/errors';

type MessageRow = typeof messages.$inferSelect;
type UploadInfo = { storageKey: string; mime: string; alt: string | null; credit: string | null };

function toChatMessage(message: MessageRow, author: SummarySource | null, upload: UploadInfo | null): ChatMessage {
  const removed: MessageRemoval | null = message.removedAt
    ? { by: message.removedBy ?? 'moderation', reason: message.removedReason }
    : null;
  return {
    id: message.id,
    roomId: message.roomId,
    kind: message.kind,
    body: removed ? '' : message.body,
    author: author ? toUserSummary(author) : null,
    attachment:
      upload && !removed
        ? {
            url: mediaUrl(upload.storageKey),
            mime: upload.mime,
            ...(upload.alt ? { alt: upload.alt } : {}),
            ...(upload.credit ? { credit: upload.credit } : {}),
          }
        : null,
    youtubeId: removed ? null : message.youtubeId,
    removed,
    createdAt: message.createdAt.toISOString(),
  };
}

export interface CreateOptions {
  /** Lets an AI character share an era photo, which belongs to no one in particular. */
  anyUpload?: boolean;
}

/**
 * Persists a message. The author always comes from the session (the 2019
 * socket handler re-broadcast whatever the client sent, author included), and
 * attachments must be uploads owned by the author. Muted authors are turned
 * away, and the body goes through the word filter first.
 */
export async function createMessage(
  ctx: AppContext,
  author: SessionUser,
  input: SendMessageInput,
  options: CreateOptions = {},
): Promise<ChatMessage> {
  await ctx.moderation.assertCanPost(author);
  const body = input.body ? await ctx.moderation.screenMessage(author, input.roomId, input.body) : '';
  const base = { roomId: input.roomId, authorId: author.id, body };
  let values: typeof messages.$inferInsert;
  let upload: UploadInfo | null = null;

  switch (input.kind) {
    case 'text':
      values = { ...base, kind: 'text' };
      break;
    case 'youtube': {
      const youtubeId = extractYouTubeId(input.url);
      if (!youtubeId) throw badRequest("That isn't a valid YouTube video link");
      values = { ...base, kind: 'youtube', youtubeId };
      break;
    }
    case 'attachment': {
      const [row] = await ctx.db
        .select()
        .from(uploads)
        .where(and(eq(uploads.id, input.uploadId), options.anyUpload ? undefined : eq(uploads.ownerId, author.id)))
        .limit(1);
      if (!row) throw badRequest('Upload not found');
      values = { ...base, kind: row.kind, attachmentId: row.id };
      upload = row;
      break;
    }
  }

  const row = first(await ctx.db.insert(messages).values(values).returning());
  return toChatMessage(row, author, upload);
}

/** Persists a message, then broadcasts it to everyone in the room. */
export async function postMessage(ctx: AppContext, author: SessionUser, input: SendMessageInput, options?: CreateOptions) {
  const message = await createMessage(ctx, author, input, options);
  ctx.io.to(roomChannel(input.roomId)).emit('message:new', message);
  ctx.moderation.onPosted(message, author);
  ctx.ai.director?.onMessage(message, author);
  return message;
}

/** Newest-first keyset pagination, returned oldest-first for display. */
export async function listMessages(
  db: Db,
  roomId: string,
  { before, limit }: { before?: number; limit: number },
): Promise<MessagePage> {
  const rows = await db
    .select({
      message: messages,
      author: summaryColumns,
      upload: { storageKey: uploads.storageKey, mime: uploads.mime, alt: uploads.alt, credit: uploads.credit },
    })
    .from(messages)
    .leftJoin(users, eq(users.id, messages.authorId))
    .leftJoin(uploads, eq(uploads.id, messages.attachmentId))
    .where(and(eq(messages.roomId, roomId), before ? lt(messages.id, before) : undefined))
    .orderBy(desc(messages.id))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit).reverse();
  return { hasMore, messages: page.map(({ message, author, upload }) => toChatMessage(message, author, upload)) };
}

export interface RemovedMessage {
  roomId: string;
  authorId: string | null;
}

/**
 * Removes a message for everyone: clears its content, tells the room, and
 * deletes its attachment's file unless something else still uses it. Returns
 * null if it was already gone.
 */
export async function removeMessage(ctx: AppContext, messageId: number, removal: MessageRemoval): Promise<RemovedMessage | null> {
  const [existing] = await ctx.db
    .select({ attachmentId: messages.attachmentId })
    .from(messages)
    .where(and(eq(messages.id, messageId), isNull(messages.removedAt)))
    .limit(1);
  if (!existing) return null;

  const [row] = await ctx.db
    .update(messages)
    .set({
      removedAt: new Date(),
      removedBy: removal.by,
      removedReason: removal.reason,
      body: '',
      youtubeId: null,
      attachmentId: null,
    })
    .where(and(eq(messages.id, messageId), isNull(messages.removedAt)))
    .returning({ roomId: messages.roomId, authorId: messages.authorId });
  if (!row) return null;

  ctx.io.to(roomChannel(row.roomId)).emit('message:removed', { roomId: row.roomId, messageId, removed: removal });
  if (existing.attachmentId) {
    await deleteUploadIfUnused(ctx, existing.attachmentId).catch((error: unknown) =>
      ctx.log.error({ err: error, uploadId: existing.attachmentId }, 'could not delete a removed upload'),
    );
  }
  return row;
}

async function deleteUploadIfUnused(ctx: AppContext, uploadId: string) {
  const [upload] = await ctx.db
    .select({ storageKey: uploads.storageKey, ownerBot: users.botKey })
    .from(uploads)
    .innerJoin(users, eq(users.id, uploads.ownerId))
    .where(eq(uploads.id, uploadId))
    .limit(1);
  // Era photos are shared by AI characters and stay.
  if (!upload || upload.ownerBot !== null) return;
  const [uses] = await ctx.db.select({ n: count() }).from(messages).where(eq(messages.attachmentId, uploadId));
  if ((uses?.n ?? 0) > 0) return;
  await ctx.db.delete(uploads).where(eq(uploads.id, uploadId));
  await fs.rm(path.join(ctx.config.uploadDir, upload.storageKey), { force: true });
}

/** Authors can delete their own messages; room owners can delete any message in their room. */
export async function deleteMessage(ctx: AppContext, user: SessionUser, messageId: number) {
  const [row] = await ctx.db
    .select({ authorId: messages.authorId, removedAt: messages.removedAt, roomId: messages.roomId, ownerId: rooms.ownerId })
    .from(messages)
    .innerJoin(rooms, eq(rooms.id, messages.roomId))
    .where(eq(messages.id, messageId))
    .limit(1);
  if (!row) throw notFound('Message not found');
  if (row.removedAt) return;
  const isAuthor = row.authorId === user.id;
  if (!isAuthor && row.ownerId !== user.id) throw forbidden('You can only delete your own messages');
  await removeMessage(ctx, messageId, { by: isAuthor ? 'author' : 'owner', reason: null });
  if (!isAuthor) await ctx.moderation.recordOwnerRemoval(user, messageId, row.roomId, row.authorId);
}
