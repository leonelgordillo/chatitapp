import fs from 'node:fs/promises';
import path from 'node:path';
import type { FastifyBaseLogger } from 'fastify';
import { inArray } from 'drizzle-orm';
import type { Db } from '../db/client';
import { uploads } from '../db/schema';
import type { BotRegistry } from './bots';
import { ERAS, personaKey, type EraPhoto } from './eras';
import { ERA_PHOTOS } from './eras/photos';

export interface SharedPhoto {
  photo: EraPhoto;
  uploadId: string;
}

const storageKeyOf = (eraId: string, photoId: string) => `era-${eraId}-${photoId}.jpg`;
const STORAGE_KEY = /\/uploads\/era-(\d{4}s)-([a-z0-9-]+)\.jpg$/;

/** The era photos, ready to attach to messages. */
export class EraPhotos {
  constructor(private readonly byKey: Map<string, SharedPhoto>) {}

  get(eraId: string, photoId: string): SharedPhoto | undefined {
    return this.byKey.get(`${eraId}:${photoId}`);
  }

  /** Which era photo an attachment URL points to, if any. */
  static idFromUrl(url: string): { eraId: string; photoId: string } | null {
    const match = STORAGE_KEY.exec(url);
    return match ? { eraId: match[1]!, photoId: match[2]! } : null;
  }
}

/**
 * Copies the era photos into upload storage and registers them as uploads
 * owned by one of their era's characters, so they're served and attached like
 * any other image. Safe to run on every start.
 */
export async function seedEraPhotos(
  db: Db,
  { sourceDir, uploadDir }: { sourceDir: string; uploadDir: string },
  bots: BotRegistry,
  log?: FastifyBaseLogger,
): Promise<EraPhotos> {
  const wanted: { eraId: string; photo: EraPhoto; ownerId: string; storageKey: string; size: number }[] = [];
  await fs.mkdir(uploadDir, { recursive: true });

  for (const era of ERAS) {
    const owner = era.personas[0] && bots.get(personaKey(era, era.personas[0]));
    if (!owner) continue;
    for (const photo of ERA_PHOTOS[era.id] ?? []) {
      const storageKey = storageKeyOf(era.id, photo.id);
      const target = path.join(uploadDir, storageKey);
      try {
        const source = path.join(sourceDir, era.id, `${photo.id}.jpg`);
        const { size } = await fs.stat(source);
        await fs.copyFile(source, target).catch(async (error: NodeJS.ErrnoException) => {
          if (error.code !== 'EEXIST') throw error;
        });
        wanted.push({ eraId: era.id, photo, ownerId: owner.user.id, storageKey, size });
      } catch (error) {
        log?.warn({ err: error, photo: `${era.id}/${photo.id}` }, 'era photo missing; characters will not share it');
      }
    }
  }
  if (wanted.length === 0) return new EraPhotos(new Map());

  await db
    .insert(uploads)
    .values(
      wanted.map((w) => ({
        ownerId: w.ownerId,
        storageKey: w.storageKey,
        mime: 'image/jpeg',
        kind: 'image' as const,
        size: w.size,
        alt: w.photo.caption,
        credit: w.photo.credit,
      })),
    )
    .onConflictDoNothing();
  const rows = await db
    .select({ id: uploads.id, storageKey: uploads.storageKey })
    .from(uploads)
    .where(inArray(uploads.storageKey, wanted.map((w) => w.storageKey)));
  const ids = new Map(rows.map((row) => [row.storageKey, row.id]));

  const byKey = new Map<string, SharedPhoto>();
  for (const w of wanted) {
    const uploadId = ids.get(w.storageKey);
    if (uploadId) byKey.set(`${w.eraId}:${w.photo.id}`, { photo: w.photo, uploadId });
  }
  return new EraPhotos(byKey);
}
