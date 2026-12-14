import type { Me, UserSummary } from '@chatit/shared';
import type { SessionUser } from '../auth/sessions';

export const mediaUrl = (storageKey: string) => `/uploads/${storageKey}`;

export function toUserSummary(user: { id: string; username: string; avatarKey: string | null }): UserSummary {
  return {
    id: user.id,
    username: user.username,
    avatarUrl: user.avatarKey ? mediaUrl(user.avatarKey) : null,
  };
}

export function toMe(user: SessionUser): Me {
  return {
    ...toUserSummary(user),
    email: user.email,
    allowInvites: user.allowInvites,
    showCreatedRooms: user.showCreatedRooms,
    createdAt: user.createdAt.toISOString(),
  };
}

/** Returns the first row of an INSERT ... RETURNING, which always has one. */
export function first<T>(rows: T[]): T {
  const row = rows[0];
  if (row === undefined) throw new Error('Expected a row to be returned');
  return row;
}
