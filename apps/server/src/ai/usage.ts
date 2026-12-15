import { and, eq, gte, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { aiUsage } from '../db/schema';
import { costMicros, type AttemptUsage } from './cost';

export type Outcome = 'posted' | 'refused' | 'truncated' | 'empty' | 'failed';

export function startOfUtcDay(now: number): Date {
  const date = new Date(now);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export async function recordUsage(
  db: Db,
  entry: { roomId: string; botId: string; model: string; outcome: Outcome; attempts: readonly AttemptUsage[] },
) {
  const sum = (pick: (attempt: AttemptUsage) => number) => entry.attempts.reduce((total, a) => total + pick(a), 0);
  await db.insert(aiUsage).values({
    roomId: entry.roomId,
    botId: entry.botId,
    model: entry.model,
    outcome: entry.outcome,
    inputTokens: sum((a) => a.inputTokens),
    outputTokens: sum((a) => a.outputTokens),
    cacheReadTokens: sum((a) => a.cacheReadTokens),
    cacheWriteTokens: sum((a) => a.cacheWrite5mTokens + a.cacheWrite1hTokens),
    costMicros: costMicros(entry.attempts),
  });
}

/** Spending since a moment, in millionths of a dollar, for one room or all of them. */
export async function spentSince(db: Db, since: Date, roomId?: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${aiUsage.costMicros}), 0)::float8` })
    .from(aiUsage)
    .where(and(gte(aiUsage.createdAt, since), roomId ? eq(aiUsage.roomId, roomId) : undefined));
  return Number(row?.total ?? 0);
}
