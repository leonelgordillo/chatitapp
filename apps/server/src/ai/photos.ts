import fs from 'node:fs/promises';
import path from 'node:path';
import type { FastifyBaseLogger } from 'fastify';
import { inArray } from 'drizzle-orm';
import type { Db } from '../db/client';
import { uploads } from '../db/schema';
import type { BotRegistry } from './bots';
import { ERAS, personaKey, type EraPhoto } from './eras';
import { ERA_PHOTOS } from './eras/photos';
import type { Storage } from '../services/storage';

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
 * Copies the era photos into upload storage (if they aren't there yet) and
 * registers them as uploads owned by one of their era's characters, so they're
 * served and attached like any other image. Safe to run on every start.
 */
export async function seedEraPhotos(
  db: Db,
  { sourceDir, storage }: { sourceDir: string; storage: Storage },
  bots: BotRegistry,
  log?: FastifyBaseLogger,
): Promise<EraPhotos> {
  const candidates = ERAS.flatMap((era) => {
    const owner = era.personas[0] && bots.get(personaKey(era, era.personas[0]));
    if (!owner) return [];
    return (ERA_PHOTOS[era.id] ?? []).map((photo) => ({
      eraId: era.id,
      photo,
      ownerId: owner.user.id,
      storageKey: storageKeyOf(era.id, photo.id),
      source: path.join(sourceDir, era.id, `${photo.id}.jpg`),
    }));
  });

  const copied = await Promise.all(
    candidates.map(async (c) => {
      try {
        const body = await fs.readFile(c.source);
        if (!(await storage.exists(c.storageKey))) await storage.put(c.storageKey, body, 'image/jpeg');
        return { ...c, size: body.length };
      } catch (error) {
        log?.warn({ err: error, photo: `${c.eraId}/${c.photo.id}` }, 'era photo unavailable; characters will not share it');
        return null;
      }
    }),
  );
  const wanted = copied.filter((c) => c !== null);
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
