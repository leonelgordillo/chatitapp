import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ClientToServerEvents, Me, ServerToClientEvents } from '@chatit/shared';
import type { FastifyInstance } from 'fastify';
import { io as connectSocket, type Socket } from 'socket.io-client';
import { expect } from 'vitest';
import { buildApp, type AppDeps } from '../src/app';
import type { Config } from '../src/config';

export const WEB_ORIGIN = 'http://localhost:5173';

export function testConfig(overrides: Partial<Config> = {}): Config {
  return {
    env: 'test',
    host: '127.0.0.1',
    port: 0,
    databaseUrl: null,
    pgliteDir: null, // in-memory Postgres
    uploadDir: fs.mkdtempSync(path.join(os.tmpdir(), 'chatit-test-uploads-')),
    storage: { kind: 'disk' },
    eraPhotoDir: fileURLToPath(new URL('../assets/era-photos', import.meta.url)),
    webDistDir: null,
    allowedOrigins: [WEB_ORIGIN],
    sessionTtlMs: 7 * 24 * 60 * 60 * 1000,
    maxImageBytes: 1024 * 1024,
    maxVideoBytes: 2 * 1024 * 1024,
    maxAvatarBytes: 512 * 1024,
    trustProxy: false,
    rateLimit: false,
    ai: { enabled: false, dailyBudgetUsd: 5, roomDailyBudgetUsd: 1 },
    moderation: { ai: false, dailyBudgetUsd: 2 },
    google: null,
    ...overrides,
  };
}

export function createTestApp(overrides: Partial<Config> = {}, deps: AppDeps = {}) {
  return buildApp(testConfig(overrides), deps);
}

export interface TestUser {
  user: Me;
  cookie: string;
  password: string;
}

let counter = 0;
/** Unique, valid usernames so tests in one file can share a database. */
export const uniqueName = (prefix: string) => `${prefix}${++counter}${Math.random().toString(36).slice(2, 6)}`;

export async function registerUser(app: FastifyInstance, username = uniqueName('user'), password = 'password123'): Promise<TestUser> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, email: `${username.toLowerCase()}@example.com`, password, confirmAge: true },
  });
  expect(res.statusCode, res.body).toBe(201);
  return { user: res.json().user, cookie: sessionCookie(res.cookies), password };
}

export function sessionCookie(cookies: { name: string; value: string }[]): string {
  const cookie = cookies.find((c) => c.name === 'chatit_session');
  if (!cookie) throw new Error('No session cookie was set');
  return `chatit_session=${cookie.value}`;
}

/** app.inject with the user's session cookie. */
export function as(app: FastifyInstance, who: TestUser) {
  const request = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: { cookie: who.cookie } });
  return {
    get: (url: string) => request('GET', url),
    post: (url: string, payload?: unknown) => request('POST', url, payload),
    patch: (url: string, payload?: unknown) => request('PATCH', url, payload),
    delete: (url: string) => request('DELETE', url),
  };
}

export function multipart(filename: string, content: Buffer, contentType = 'application/octet-stream') {
  const boundary = `----chatit${Math.random().toString(16).slice(2)}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    payload: Buffer.concat([head, content, tail]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

/** A valid 1x1 PNG. */
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

// ---- Socket.io helpers -----------------------------------------------------

export type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export async function listen(app: FastifyInstance): Promise<string> {
  await app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = app.server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

export function connect(url: string, headers: Record<string, string> = {}): Promise<ClientSocket> {
  const socket: ClientSocket = connectSocket(url, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: headers,
  });
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (error) => {
      socket.close();
      reject(error);
    });
  });
}

/** Resolves with the next matching event, or rejects after a timeout. */
export function nextEvent<E extends keyof ServerToClientEvents>(
  socket: ClientSocket,
  event: E,
  match: (...args: Parameters<ServerToClientEvents[E]>) => boolean = () => true,
  timeoutMs = 3000,
): Promise<Parameters<ServerToClientEvents[E]>[0]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler as never);
      reject(new Error(`Timed out waiting for ${String(event)}`));
    }, timeoutMs);
    const handler = (...args: Parameters<ServerToClientEvents[E]>) => {
      if (!match(...args)) return;
      clearTimeout(timer);
      socket.off(event, handler as never);
      resolve(args[0]);
    };
    socket.on(event, handler as never);
  });
}

/** Asserts that no matching event arrives within the window. */
export async function expectNoEvent<E extends keyof ServerToClientEvents>(
  socket: ClientSocket,
  event: E,
  windowMs = 300,
): Promise<void> {
  await expect(nextEvent(socket, event, () => true, windowMs)).rejects.toThrow('Timed out');
}
