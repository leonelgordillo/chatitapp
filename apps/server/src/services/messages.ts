import { extractYouTubeId, type Attachment, type ChatMessage, type MessagePage, type SendMessageInput } from '@chatit/shared';
import { and, desc, eq, lt } from 'drizzle-orm';
import type { SessionUser } from '../auth/sessions';
import { roomChannel, type AppContext } from '../context';
import type { Db } from '../db/client';
import { messages, uploads, users } from '../db/schema';
import { first, mediaUrl, summaryColumns, toUserSummary } from '../lib/dto';
import { badRequest } from '../lib/errors';

/**
 * Persists a message. The author always comes from the session (the 2019
 * socket handler re-broadcast whatever the client sent, author included), and
 * attachments must be uploads owned by the author.
 */
export async function createMessage(ctx: AppContext, author: SessionUser, input: SendMessageInput): Promise<ChatMessage> {
  const base = { roomId: input.roomId, authorId: author.id };
  let values: typeof messages.$inferInsert;
  let attachment: Attachment | null = null;

  switch (input.kind) {
    case 'text':
      values = { ...base, kind: 'text', body: input.body };
      break;
    case 'youtube': {
      const youtubeId = extractYouTubeId(input.url);
      if (!youtubeId) throw badRequest("That isn't a valid YouTube video link");
      values = { ...base, kind: 'youtube', youtubeId, body: input.body ?? '' };
      break;
    }
    case 'attachment': {
      const [upload] = await ctx.db
        .select()
        .from(uploads)
        .where(and(eq(uploads.id, input.uploadId), eq(uploads.ownerId, author.id)))
        .limit(1);
      if (!upload) throw badRequest('Upload not found');
      values = { ...base, kind: upload.kind, attachmentId: upload.id, body: input.body ?? '' };
      attachment = { url: mediaUrl(upload.storageKey), mime: upload.mime };
      break;
    }
  }

  const row = first(await ctx.db.insert(messages).values(values).returning());
  return {
    id: row.id,
    roomId: row.roomId,
    kind: row.kind,
    body: row.body,
    author: toUserSummary(author),
    attachment,
    youtubeId: row.youtubeId,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Persists a message, then broadcasts it to everyone in the room. */
export async function postMessage(ctx: AppContext, author: SessionUser, input: SendMessageInput) {
  const message = await createMessage(ctx, author, input);
  ctx.io.to(roomChannel(input.roomId)).emit('message:new', message);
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
      upload: { storageKey: uploads.storageKey, mime: uploads.mime },
    })
    .from(messages)
    .leftJoin(users, eq(users.id, messages.authorId))
    .leftJoin(uploads, eq(uploads.id, messages.attachmentId))
    .where(and(eq(messages.roomId, roomId), before ? lt(messages.id, before) : undefined))
    .orderBy(desc(messages.id))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit).reverse();
  return {
    hasMore,
    messages: page.map(({ message, author, upload }) => ({
      id: message.id,
      roomId: message.roomId,
      kind: message.kind,
      body: message.body,
      author: author ? toUserSummary(author) : null,
      attachment: upload ? { url: mediaUrl(upload.storageKey), mime: upload.mime } : null,
      youtubeId: message.youtubeId,
      createdAt: message.createdAt.toISOString(),
    })),
  };
}
