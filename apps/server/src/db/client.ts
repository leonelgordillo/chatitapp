import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { drizzle as drizzlePostgres } from 'drizzle-orm/postgres-js';
import { migrate as migratePostgres } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import type { Config } from '../config';
import * as schema from './schema';

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface Database {
  db: Db;
  close: () => Promise<void>;
}

/** Finds apps/server/drizzle whether running from src/ (tsx, vitest) or dist/ (bundled). */
function migrationsFolder(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const candidate = path.join(dir, 'drizzle');
    if (fs.existsSync(path.join(candidate, 'meta', '_journal.json'))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('Could not find the drizzle migrations folder');
    dir = parent;
  }
}

/**
 * Opens the database and applies pending migrations.
 * Uses real Postgres when DATABASE_URL is set, otherwise embedded PGlite
 * (on disk in development, in memory when pgliteDir is null).
 */
export async function openDatabase(config: Pick<Config, 'databaseUrl' | 'pgliteDir'>): Promise<Database> {
  const folder = migrationsFolder();

  if (config.databaseUrl) {
    const client = postgres(config.databaseUrl, { max: 10, onnotice: () => {} });
    const db = drizzlePostgres({ client, schema });
    await migratePostgres(db, { migrationsFolder: folder });
    return { db: db as unknown as Db, close: () => client.end() };
  }

  if (config.pgliteDir) fs.mkdirSync(config.pgliteDir, { recursive: true });
  const client = config.pgliteDir ? new PGlite(config.pgliteDir) : new PGlite();
  const db = drizzlePglite({ client, schema });
  await migratePglite(db, { migrationsFolder: folder });
  return { db: db as unknown as Db, close: () => client.close() };
}
