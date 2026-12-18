import { createHash, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { sessions, users, type UserRow } from '../db/schema';

export const SESSION_COOKIE = 'chatit_session';

/** A user as the app handles them: never with the password hash, only whether there is one. */
export type SessionUser = Omit<UserRow, 'passwordHash'> & { hasPassword: boolean };

export function toSessionUser({ passwordHash, ...user }: UserRow): SessionUser {
  return { ...user, hasPassword: passwordHash !== null };
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createSession(db: Db, userId: string, ttlMs: number) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + ttlMs);
  await db.insert(sessions).values({ id: hashToken(token), userId, expiresAt });
  return { token, expiresAt };
}

export interface ValidatedSession {
  user: SessionUser;
  expiresAt: Date;
  /** True when the expiry was extended and the cookie should be re-sent. */
  renewed: boolean;
}

export async function validateSession(db: Db, token: string | undefined, ttlMs: number): Promise<ValidatedSession | null> {
  if (!token || token.length > 128) return null;
  const id = hashToken(token);

  const [row] = await db
    .select({ user: users, expiresAt: sessions.expiresAt })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, id))
    .limit(1);
  if (!row) return null;

  const now = Date.now();
  if (row.expiresAt.getTime() <= now) {
    await db.delete(sessions).where(eq(sessions.id, id));
    return null;
  }

  // Sliding expiry: active users stay signed in.
  let expiresAt = row.expiresAt;
  let renewed = false;
  if (expiresAt.getTime() - now < ttlMs / 2) {
    expiresAt = new Date(now + ttlMs);
    renewed = true;
    await db.update(sessions).set({ expiresAt }).where(eq(sessions.id, id));
  }

  return { user: toSessionUser(row.user), expiresAt, renewed };
}

export async function deleteSession(db: Db, token: string | undefined) {
  if (!token) return;
  await db.delete(sessions).where(eq(sessions.id, hashToken(token)));
}

export async function deleteUserSessions(db: Db, userId: string) {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}
