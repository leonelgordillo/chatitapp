import fs from 'node:fs';
import path from 'node:path';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { sql } from 'drizzle-orm';
import Fastify, { type FastifyError, type FastifyInstance, type FastifyReply, type FastifyServerOptions } from 'fastify';
import { Server } from 'socket.io';
import { seedBots } from './ai/bots';
import { claudeGenerator, type ReplyGenerator } from './ai/claude';
import { seedEraPhotos } from './ai/photos';
import { Director, type DirectorOptions } from './ai/director';
import { GoogleSignIn, type GoogleCodeExchange } from './auth/google';
import { registerSessionHook } from './auth/hooks';
import type { Config } from './config';
import type { AppContext, ChatServer } from './context';
import { openDatabase } from './db/client';
import { forbidden, HttpError } from './lib/errors';
import { claudeClassifier, type ModerationClassifier } from './moderation/classifier';
import { Moderator, type ModeratorOptions } from './moderation/moderator';
import { Presence } from './realtime/presence';
import { setupRealtime } from './realtime/socket';
import { WatchParties, youtubeTitle, type VideoTitleLookup } from './realtime/watch';
import { authRoutes } from './routes/auth';
import { eraRoutes } from './routes/eras';
import { googleRoutes } from './routes/google';
import { messageRoutes } from './routes/messages';
import { roomRoutes } from './routes/rooms';
import { socialRoutes } from './routes/social';
import { uploadRoutes } from './routes/uploads';
import { diskStorage, s3Storage, type Storage } from './services/storage';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Same-origin requests and configured web origins only. Browsers always send
 * Origin on cross-site requests, so this blocks CSRF and cross-site WebSocket
 * hijacking. Requests without an Origin come from non-browser clients, which
 * don't carry a victim's cookies.
 */
export function isAllowedOrigin(origin: string | undefined, host: string | undefined, allowed: string[]): boolean {
  if (!origin) return true;
  if (allowed.includes(origin)) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function loggerOptions(config: Config): FastifyServerOptions['logger'] {
  if (config.env === 'test') return false;
  if (config.env === 'production') return { level: 'info' };
  return {
    level: 'debug',
    transport: { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' } },
  };
}

/** Upload keys the app creates: a UUID or era photo name plus an extension. */
const STORAGE_KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

function storageFor(config: Config): Storage {
  return config.storage.kind === 's3' ? s3Storage(config.storage) : diskStorage(config.uploadDir);
}

/** Test seams for the AI characters, moderation and storage. */
export interface AppDeps {
  replyGenerator?: ReplyGenerator;
  director?: Partial<DirectorOptions>;
  moderationClassifier?: ModerationClassifier;
  moderation?: Partial<ModeratorOptions>;
  /** Video titles for watch parties. Tests get no network lookups unless they pass one. */
  videoTitle?: VideoTitleLookup;
  storage?: Storage;
  /** Google's code-for-token exchange, so tests don't call Google. */
  googleExchange?: GoogleCodeExchange;
}

export async function buildApp(config: Config, deps: AppDeps = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: loggerOptions(config), trustProxy: config.trustProxy, bodyLimit: 256 * 1024 });
  const database = await openDatabase(config);
  const bots = await seedBots(database.db, app.log);
  const storage = deps.storage ?? storageFor(config);
  const photos = await seedEraPhotos(database.db, { sourceDir: config.eraPhotoDir, storage }, bots, app.log);
  // With bucket storage, browsers load media from the bucket's public URL.
  const mediaOrigins = storage.publicBaseUrl ? [new URL(storage.publicBaseUrl).origin] : [];

  const io: ChatServer = new Server(app.server, {
    serveClient: false,
    cors: { origin: config.allowedOrigins, credentials: true },
    allowRequest: (req, callback) =>
      callback(null, isAllowedOrigin(req.headers.origin, req.headers.host, config.allowedOrigins)),
  });

  const ctx: AppContext = {
    config,
    db: database.db,
    io,
    presence: new Presence(),
    log: app.log,
    ai: { enabled: config.ai.enabled, bots, photos, director: null },
    moderation: null as unknown as Moderator,
    watch: null as unknown as WatchParties,
    storage,
    google: config.google ? new GoogleSignIn(config.google, deps.googleExchange) : null,
  };
  ctx.watch = new WatchParties(ctx, deps.videoTitle ?? (config.env === 'test' ? async () => null : youtubeTitle));
  const classifier = config.moderation.ai ? (deps.moderationClassifier ?? claudeClassifier()) : null;
  ctx.moderation = new Moderator(ctx, classifier, deps.moderation);
  if (config.ai.enabled) {
    ctx.ai.director = new Director(ctx, deps.replyGenerator ?? claudeGenerator(), deps.director);
  }
  app.decorate('ctx', ctx);

  await app.register(cookie);
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        // The YouTube IFrame Player API, for watch parties.
        scriptSrc: ["'self'", 'https://www.youtube.com', 'https://s.ytimg.com'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://i.ytimg.com', ...mediaOrigins],
        mediaSrc: ["'self'", 'blob:', ...mediaOrigins],
        frameSrc: ['https://www.youtube-nocookie.com'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    // Helmet defaults to no-referrer, but YouTube refuses embeds that send no referrer.
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });
  if (config.rateLimit) await app.register(rateLimit, { global: false });
  await app.register(multipart, {
    limits: { fileSize: Math.max(config.maxImageBytes, config.maxVideoBytes), files: 1, fields: 5, parts: 6 },
  });

  app.addHook('onRequest', async (request) => {
    if (SAFE_METHODS.has(request.method)) return;
    if (!isAllowedOrigin(request.headers.origin, request.headers.host, config.allowedOrigins)) {
      throw forbidden('Cross-site request blocked');
    }
  });
  registerSessionHook(app, ctx);

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof HttpError) {
      return reply.code(error.statusCode).send({ error: error.message, details: error.details });
    }
    if (error.statusCode && error.statusCode < 500) {
      const message = error.code === 'FST_REQ_FILE_TOO_LARGE' ? 'That file is too large' : error.message;
      return reply.code(error.statusCode).send({ error: message });
    }
    request.log.error({ err: error }, 'unhandled error');
    return reply.code(500).send({ error: 'Something went wrong' });
  });

  authRoutes(app, ctx);
  googleRoutes(app, ctx);
  eraRoutes(app, ctx);
  messageRoutes(app, ctx);
  roomRoutes(app, ctx);
  socialRoutes(app, ctx);
  uploadRoutes(app, ctx);

  // For load balancers and uptime checks: the server is up and the database answers.
  app.get('/api/health', async (request, reply) => {
    try {
      await ctx.db.execute(sql`select 1`);
      return { ok: true };
    } catch (error) {
      request.log.error({ err: error }, 'health check failed');
      return reply.code(503).send({ ok: false });
    }
  });

  // Uploaded media: random file names, detected types only, never sniffed as HTML.
  const publicBase = storage.publicBaseUrl;
  if (publicBase) {
    // Files live in a bucket. URLs stay /uploads/<key> (so they survive a change of
    // storage) and redirect there; browsers may cache the redirect, as keys never change.
    app.get<{ Params: { key: string } }>('/uploads/:key', (request, reply) => {
      const { key } = request.params;
      if (!STORAGE_KEY.test(key)) return reply.code(404).send({ error: 'Not found' });
      return reply.header('Cache-Control', 'public, max-age=86400').redirect(`${publicBase}/${key}`, 302);
    });
  } else {
    fs.mkdirSync(config.uploadDir, { recursive: true });
    await app.register(fastifyStatic, {
      root: config.uploadDir,
      prefix: '/uploads/',
      index: false,
      dotfiles: 'deny',
      immutable: true,
      maxAge: '365d',
      setHeaders: (reply) => {
        reply.header('X-Content-Type-Options', 'nosniff');
      },
    });
  }

  // The built web app (production). In development Vite serves it instead.
  const webRoot = config.webDistDir;
  const serveWeb = webRoot !== null && fs.existsSync(path.join(webRoot, 'index.html'));
  // index.html must be revalidated on every load so a deploy takes effect; the
  // fingerprinted files Vite puts in assets/ can be cached for good.
  const sendIndex = (reply: FastifyReply) =>
    reply.type('text/html').header('Cache-Control', 'no-cache').sendFile('index.html', webRoot ?? '', { cacheControl: false });
  if (serveWeb) {
    await app.register(fastifyStatic, {
      root: webRoot,
      prefix: '/',
      decorateReply: false,
      index: false,
      cacheControl: false,
      setHeaders: (reply, filePath) => {
        const fingerprinted = filePath.includes(`${path.sep}assets${path.sep}`);
        reply.header('Cache-Control', fingerprinted ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
    app.get('/', (_request, reply) => sendIndex(reply));
  }

  app.setNotFoundHandler((request, reply) => {
    const isAsset = request.url.startsWith('/api/') || request.url.startsWith('/uploads/');
    if (serveWeb && request.method === 'GET' && !isAsset) {
      // Client-side routes (/rooms/abc, /u/alice) all load the SPA.
      return sendIndex(reply);
    }
    return reply.code(404).send({ error: 'Not found' });
  });

  setupRealtime(app, ctx);

  app.addHook('preClose', async () => {
    await ctx.ai.director?.close();
    await ctx.moderation.close();
    io.local.disconnectSockets(true);
  });
  app.addHook('onClose', async () => {
    await new Promise<void>((resolve) => io.close(() => resolve()));
    await database.close();
  });

  return app;
}
