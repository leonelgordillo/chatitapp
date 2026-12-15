import path from 'node:path';
import { z } from 'zod';

export interface AiConfig {
  /** Whether AI characters talk in era rooms. Needs Claude credentials (ant auth login or ANTHROPIC_API_KEY). */
  enabled: boolean;
  /** Spending limits per UTC day, in US dollars, across all rooms and per room. */
  dailyBudgetUsd: number;
  roomDailyBudgetUsd: number;
}

export interface Config {
  env: 'development' | 'test' | 'production';
  host: string;
  port: number;
  /** Postgres connection string. When unset, an embedded PGlite database is used. */
  databaseUrl: string | null;
  /** PGlite data directory; null keeps the database in memory (tests). */
  pgliteDir: string | null;
  uploadDir: string;
  /** Built web app to serve in production; null disables it. */
  webDistDir: string | null;
  /** Origins allowed to make cookie-authenticated requests (the web app's URL). */
  allowedOrigins: string[];
  sessionTtlMs: number;
  maxImageBytes: number;
  maxVideoBytes: number;
  maxAvatarBytes: number;
  trustProxy: boolean;
  rateLimit: boolean;
  ai: AiConfig;
}

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().optional(),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1).optional(),
  PGLITE_DIR: z.string().default('./data/pglite'),
  UPLOAD_DIR: z.string().default('./data/uploads'),
  WEB_DIST_DIR: z.string().default('../web/dist'),
  APP_ORIGIN: z.string().default('http://localhost:5173'),
  SESSION_TTL_DAYS: z.coerce.number().positive().default(30),
  MAX_IMAGE_MB: z.coerce.number().positive().default(10),
  MAX_VIDEO_MB: z.coerce.number().positive().default(50),
  TRUST_PROXY: bool.default(false),
  RATE_LIMIT: bool.default(true),
  AI_ENABLED: bool.optional(),
  AI_DAILY_BUDGET_USD: z.coerce.number().nonnegative().default(5),
  AI_ROOM_DAILY_BUDGET_USD: z.coerce.number().nonnegative().default(1),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_AUTH_TOKEN: z.string().optional(),
});

const MB = 1024 * 1024;

export function configFromEnv(source: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment configuration:\n  ${problems.join('\n  ')}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === 'production' && !env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required in production');
  }

  return {
    env: env.NODE_ENV,
    host: env.HOST ?? (env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1'),
    port: env.PORT,
    databaseUrl: env.DATABASE_URL ?? null,
    pgliteDir: path.resolve(env.PGLITE_DIR),
    uploadDir: path.resolve(env.UPLOAD_DIR),
    webDistDir: path.resolve(env.WEB_DIST_DIR),
    allowedOrigins: env.APP_ORIGIN.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    sessionTtlMs: env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
    maxImageBytes: env.MAX_IMAGE_MB * MB,
    maxVideoBytes: env.MAX_VIDEO_MB * MB,
    maxAvatarBytes: 2 * MB,
    trustProxy: env.TRUST_PROXY,
    rateLimit: env.RATE_LIMIT,
    ai: {
      // On by default when a key is in the environment. After `ant auth login` there's
      // no variable to see, so set AI_ENABLED=true.
      enabled: env.AI_ENABLED ?? Boolean(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN),
      dailyBudgetUsd: env.AI_DAILY_BUDGET_USD,
      roomDailyBudgetUsd: env.AI_ROOM_DAILY_BUDGET_USD,
    },
  };
}
