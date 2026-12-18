import path from 'node:path';
import { z } from 'zod';

export interface AiConfig {
  /** Whether AI characters talk in era rooms. Needs Claude credentials (ant auth login or ANTHROPIC_API_KEY). */
  enabled: boolean;
  /** Spending limits per UTC day, in US dollars, across all rooms and per room. */
  dailyBudgetUsd: number;
  roomDailyBudgetUsd: number;
}

export interface ModerationConfig {
  /** Whether Claude reviews messages and images. The word filter always runs. */
  ai: boolean;
  /** Spending limit per UTC day for moderation checks, in US dollars. */
  dailyBudgetUsd: number;
}

/** Sign in with Google: an OAuth client from the Google Cloud console. */
export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  /** Where Google sends people back; must be listed on the OAuth client exactly. */
  redirectUri: string;
}

/** Where uploads are kept: a local folder, or an S3-compatible bucket such as Cloudflare R2. */
export type StorageConfig =
  | { kind: 'disk' }
  | {
      kind: 's3';
      endpoint: string;
      bucket: string;
      accessKeyId: string;
      secretAccessKey: string;
      region: string;
      /** Public URL of the bucket; browsers load files from here. */
      publicUrl: string;
    };

export interface Config {
  env: 'development' | 'test' | 'production';
  host: string;
  port: number;
  /** Postgres connection string. When unset, an embedded PGlite database is used. */
  databaseUrl: string | null;
  /** PGlite data directory; null keeps the database in memory (tests). */
  pgliteDir: string | null;
  /** Upload folder when storage is "disk". */
  uploadDir: string;
  storage: StorageConfig;
  /** The period photos AI characters share (copied into upload storage at startup). */
  eraPhotoDir: string;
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
  moderation: ModerationConfig;
  /** Null when Google sign-in isn't set up. */
  google: GoogleConfig | null;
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
  UPLOAD_STORAGE: z.enum(['disk', 's3']).default('disk'),
  S3_ENDPOINT: z.url().optional(),
  S3_BUCKET: z.string().min(1).optional(),
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  S3_REGION: z.string().min(1).default('auto'),
  S3_PUBLIC_URL: z.url().optional(),
  ERA_PHOTO_DIR: z.string().default('./assets/era-photos'),
  WEB_DIST_DIR: z.string().default('../web/dist'),
  APP_ORIGIN: z.string().optional(),
  SESSION_TTL_DAYS: z.coerce.number().positive().default(30),
  MAX_IMAGE_MB: z.coerce.number().positive().default(10),
  MAX_VIDEO_MB: z.coerce.number().positive().default(50),
  TRUST_PROXY: bool.optional(),
  RATE_LIMIT: bool.default(true),
  AI_ENABLED: bool.optional(),
  AI_DAILY_BUDGET_USD: z.coerce.number().nonnegative().default(5),
  AI_ROOM_DAILY_BUDGET_USD: z.coerce.number().nonnegative().default(1),
  MODERATION_AI: bool.optional(),
  MODERATION_DAILY_BUDGET_USD: z.coerce.number().nonnegative().default(2),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_AUTH_TOKEN: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  GOOGLE_REDIRECT_URI: z.url().optional(),
  // Set by Render on its services.
  RENDER: z.string().optional(),
  RENDER_EXTERNAL_URL: z.string().optional(),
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

  const storage = storageFromEnv(env);

  // On by default when a key is in the environment. After `ant auth login` there's
  // no variable to see, so set AI_ENABLED=true.
  const aiEnabled = env.AI_ENABLED ?? Boolean(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN);

  // On Render the service's own URL works without setting anything; set APP_ORIGIN
  // for a custom domain (comma-separate several).
  const allowedOrigins = (env.APP_ORIGIN || env.RENDER_EXTERNAL_URL || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  return {
    env: env.NODE_ENV,
    host: env.HOST ?? (env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1'),
    port: env.PORT,
    databaseUrl: env.DATABASE_URL ?? null,
    pgliteDir: path.resolve(env.PGLITE_DIR),
    uploadDir: path.resolve(env.UPLOAD_DIR),
    storage,
    eraPhotoDir: path.resolve(env.ERA_PHOTO_DIR),
    webDistDir: path.resolve(env.WEB_DIST_DIR),
    allowedOrigins,
    sessionTtlMs: env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
    maxImageBytes: env.MAX_IMAGE_MB * MB,
    maxVideoBytes: env.MAX_VIDEO_MB * MB,
    maxAvatarBytes: 2 * MB,
    // Behind Render's load balancer, client addresses come from X-Forwarded-For.
    trustProxy: env.TRUST_PROXY ?? env.RENDER === 'true',
    rateLimit: env.RATE_LIMIT,
    ai: {
      enabled: aiEnabled,
      dailyBudgetUsd: env.AI_DAILY_BUDGET_USD,
      roomDailyBudgetUsd: env.AI_ROOM_DAILY_BUDGET_USD,
    },
    moderation: {
      ai: env.MODERATION_AI ?? aiEnabled,
      dailyBudgetUsd: env.MODERATION_DAILY_BUDGET_USD,
    },
    google: googleFromEnv(env, allowedOrigins[0]),
  };
}

function googleFromEnv(env: z.infer<typeof envSchema>, appOrigin: string | undefined): GoogleConfig | null {
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = env;
  if (!clientId && !clientSecret) return null;
  if (!clientId || !clientSecret) {
    throw new Error('Google sign-in needs both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET');
  }
  // Google sends people back to the web app's origin; in development Vite passes /api on to this server.
  const redirectUri = env.GOOGLE_REDIRECT_URI ?? `${appOrigin}/api/auth/google/callback`;
  return { clientId, clientSecret, redirectUri };
}

function storageFromEnv(env: z.infer<typeof envSchema>): StorageConfig {
  if (env.UPLOAD_STORAGE === 'disk') return { kind: 'disk' };
  const required = {
    S3_ENDPOINT: env.S3_ENDPOINT,
    S3_BUCKET: env.S3_BUCKET,
    S3_ACCESS_KEY_ID: env.S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: env.S3_SECRET_ACCESS_KEY,
    S3_PUBLIC_URL: env.S3_PUBLIC_URL,
  };
  const missing = Object.entries(required)
    .filter(([, value]) => !value)
    .map(([key]) => key);
  if (missing.length > 0) {
    throw new Error(`UPLOAD_STORAGE=s3 needs ${missing.join(', ')}`);
  }
  return {
    kind: 's3',
    endpoint: env.S3_ENDPOINT!,
    bucket: env.S3_BUCKET!,
    accessKeyId: env.S3_ACCESS_KEY_ID!,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
    region: env.S3_REGION,
    publicUrl: env.S3_PUBLIC_URL!,
  };
}
