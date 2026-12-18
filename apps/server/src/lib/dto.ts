import type { Me, UserSummary } from '@chatit/shared';
import type { SessionUser } from '../auth/sessions';
import { users } from '../db/schema';

export const mediaUrl = (storageKey: string) => `/uploads/${storageKey}`;

/** The columns toUserSummary needs, for selects that join users. */
export const summaryColumns = {
  id: users.id,
  username: users.username,
  avatarKey: users.avatarKey,
  botKey: users.botKey,
};

export interface SummarySource {
  id: string;
  username: string;
  avatarKey: string | null;
  botKey: string | null;
}

export function toUserSummary(user: SummarySource): UserSummary {
  return {
    id: user.id,
    username: user.username,
    avatarUrl: user.avatarKey ? mediaUrl(user.avatarKey) : null,
    isBot: user.botKey !== null,
  };
}

export function toMe(user: SessionUser): Me {
  return {
    ...toUserSummary(user),
    email: user.email,
    allowInvites: user.allowInvites,
    showCreatedRooms: user.showCreatedRooms,
    hasPassword: user.hasPassword,
    googleConnected: user.googleId !== null,
    createdAt: user.createdAt.toISOString(),
  };
}

/** Returns the first row of an INSERT ... RETURNING, which always has one. */
export function first<T>(rows: T[]): T {
  const row = rows[0];
  if (row === undefined) throw new Error('Expected a row to be returned');
  return row;
}
