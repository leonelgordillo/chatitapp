import { randomUUID } from 'node:crypto';
import type { Upload } from '@chatit/shared';
import { fileTypeFromBuffer } from 'file-type';
import type { AppContext } from '../context';
import type { SessionUser } from '../auth/sessions';
import { uploads } from '../db/schema';
import { first, mediaUrl } from '../lib/dto';
import { HttpError } from '../lib/errors';

type MediaKind = 'image' | 'video';

/** Allowed formats, keyed by the type detected from the file's bytes (never the client's claim). */
const FORMATS: Record<string, { kind: MediaKind; ext: string }> = {
  'image/png': { kind: 'image', ext: 'png' },
  'image/jpeg': { kind: 'image', ext: 'jpg' },
  'image/gif': { kind: 'image', ext: 'gif' },
  'image/webp': { kind: 'image', ext: 'webp' },
  'video/webm': { kind: 'video', ext: 'webm' },
  'video/mp4': { kind: 'video', ext: 'mp4' },
};

const MB = 1024 * 1024;

interface StoreOptions {
  allow: MediaKind[];
  maxImageBytes: number;
  maxVideoBytes: number;
}

/**
 * Validates and stores an uploaded file under a random name.
 * Storage keys are random UUIDs, so clients never influence the path. In 2019,
 * route params chose the folder, which allowed path traversal.
 */
export async function storeMedia(
  ctx: AppContext,
  owner: Pick<SessionUser, 'id' | 'botKey'>,
  buffer: Buffer,
  options: StoreOptions,
): Promise<Upload> {
  const detected = await fileTypeFromBuffer(buffer);
  const format = detected ? FORMATS[detected.mime] : undefined;
  if (!detected || !format || !options.allow.includes(format.kind)) {
    const allowed = options.allow.includes('video') ? 'PNG, JPEG, GIF, WebP, WebM and MP4' : 'PNG, JPEG, GIF and WebP';
    throw new HttpError(415, `Only ${allowed} files are supported`);
  }

  const limit = format.kind === 'image' ? options.maxImageBytes : options.maxVideoBytes;
  if (buffer.length > limit) {
    throw new HttpError(413, `That file is too large (the limit is ${Math.round(limit / MB)} MB)`);
  }

  // Images are checked before anything is written. Videos can only be reported.
  if (format.kind === 'image') await ctx.moderation.checkImage(owner, buffer);

  const storageKey = `${randomUUID()}.${format.ext}`;
  try {
    await ctx.storage.put(storageKey, buffer, detected.mime);
  } catch (error) {
    ctx.log.error({ err: error, storageKey }, 'could not save an upload');
    throw new HttpError(503, "We couldn't save that file just now. Try again in a moment.");
  }

  const row = first(
    await ctx.db
      .insert(uploads)
      .values({ ownerId: owner.id, storageKey, mime: detected.mime, kind: format.kind, size: buffer.length })
      .returning(),
  );
  return { id: row.id, url: mediaUrl(storageKey), mime: row.mime, kind: row.kind };
}
