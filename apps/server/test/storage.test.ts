import type { ChatMessage } from '@chatit/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedEraPhotos } from '../src/ai/photos';
import { configFromEnv } from '../src/config';
import { s3Storage } from '../src/services/storage';
import { as, createTestApp, multipart, registerUser, testConfig, TINY_PNG, type TestUser } from './helpers';

const ENDPOINT = 'https://account.r2.cloudflarestorage.com';
const PUBLIC_URL = 'https://media.example.com';

/** An in-memory S3 bucket that records the requests it gets. */
class FakeBucket {
  objects = new Map<string, { body: Buffer; type: string | null; cacheControl: string | null }>();
  requests: { method: string; key: string; signed: boolean }[] = [];
  /** Statuses to answer with, in order, before behaving normally. */
  failures: number[] = [];

  fetch = async (request: Request): Promise<Response> => {
    const [bucket, ...rest] = new URL(request.url).pathname.slice(1).split('/');
    const key = decodeURIComponent(rest.join('/'));
    expect(bucket).toBe('chatit-media');
    this.requests.push({
      method: request.method,
      key,
      signed: (request.headers.get('authorization') ?? '').startsWith('AWS4-HMAC-SHA256 Credential=key-id/'),
    });
    const failure = this.failures.shift();
    if (failure) return new Response('<Error>nope</Error>', { status: failure });
    switch (request.method) {
      case 'PUT':
        this.objects.set(key, {
          body: Buffer.from(await request.arrayBuffer()),
          type: request.headers.get('content-type'),
          cacheControl: request.headers.get('cache-control'),
        });
        return new Response(null, { status: 200 });
      case 'HEAD':
        return new Response(null, { status: this.objects.has(key) ? 200 : 404 });
      case 'DELETE':
        this.objects.delete(key);
        return new Response(null, { status: 204 });
      default:
        return new Response(null, { status: 405 });
    }
  };

  storage() {
    return s3Storage({
      endpoint: `${ENDPOINT}/`,
      bucket: 'chatit-media',
      accessKeyId: 'key-id',
      secretAccessKey: 'secret',
      region: 'auto',
      publicUrl: `${PUBLIC_URL}/`,
      fetch: this.fetch,
    });
  }
}

describe('S3 storage', () => {
  it('writes, checks and deletes signed objects in the bucket', async () => {
    const bucket = new FakeBucket();
    const storage = bucket.storage();
    expect(storage.publicBaseUrl).toBe(PUBLIC_URL);

    await storage.put('abc.png', TINY_PNG, 'image/png');
    expect(bucket.objects.get('abc.png')).toEqual({
      body: TINY_PNG,
      type: 'image/png',
      cacheControl: 'public, max-age=31536000, immutable',
    });
    expect(await storage.exists('abc.png')).toBe(true);
    await storage.remove('abc.png');
    expect(await storage.exists('abc.png')).toBe(false);
    // Deleting something that's already gone is fine.
    await storage.remove('abc.png');
    expect(bucket.requests.every((request) => request.signed)).toBe(true);
  });

  it('retries server errors, and reports other failures', async () => {
    const bucket = new FakeBucket();
    const storage = bucket.storage();
    bucket.failures = [503];
    await storage.put('retry.png', TINY_PNG, 'image/png');
    expect(bucket.requests.map((r) => r.method)).toEqual(['PUT', 'PUT']);
    expect(bucket.objects.has('retry.png')).toBe(true);

    bucket.failures = [403];
    await expect(storage.put('denied.png', TINY_PNG, 'image/png')).rejects.toThrow('Storage PUT denied.png failed: 403');
    bucket.failures = [500, 500, 500];
    await expect(storage.exists('down.png')).rejects.toThrow('Storage HEAD down.png failed: 500');
  });
});

describe('configuration', () => {
  it('needs every bucket setting for S3 storage', () => {
    expect(() => configFromEnv({ UPLOAD_STORAGE: 's3', S3_BUCKET: 'media' })).toThrow(
      'UPLOAD_STORAGE=s3 needs S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_PUBLIC_URL',
    );
    const config = configFromEnv({
      UPLOAD_STORAGE: 's3',
      S3_ENDPOINT: ENDPOINT,
      S3_BUCKET: 'media',
      S3_ACCESS_KEY_ID: 'id',
      S3_SECRET_ACCESS_KEY: 'secret',
      S3_PUBLIC_URL: PUBLIC_URL,
    });
    expect(config.storage).toEqual({
      kind: 's3',
      endpoint: ENDPOINT,
      bucket: 'media',
      accessKeyId: 'id',
      secretAccessKey: 'secret',
      region: 'auto',
      publicUrl: PUBLIC_URL,
    });
    expect(configFromEnv({}).storage).toEqual({ kind: 'disk' });
  });

  it('works on Render without extra settings, and lets explicit ones win', () => {
    const render = { RENDER: 'true', RENDER_EXTERNAL_URL: 'https://chatit.onrender.com' };
    expect(configFromEnv(render)).toMatchObject({ allowedOrigins: ['https://chatit.onrender.com'], trustProxy: true });
    expect(configFromEnv({ ...render, APP_ORIGIN: 'https://chat.example.com', TRUST_PROXY: 'false' })).toMatchObject({
      allowedOrigins: ['https://chat.example.com'],
      trustProxy: false,
    });
    expect(configFromEnv({})).toMatchObject({ allowedOrigins: ['http://localhost:5173'], trustProxy: false });
  });
});

describe('an app storing uploads in a bucket', () => {
  let app: FastifyInstance;
  let bucket: FakeBucket;
  let alice: TestUser;

  beforeAll(async () => {
    bucket = new FakeBucket();
    app = await createTestApp({}, { storage: bucket.storage() });
    alice = await registerUser(app);
  });
  afterAll(async () => {
    await app.close();
  });

  function upload(content = TINY_PNG) {
    const body = multipart('cat.png', content, 'image/png');
    return app.inject({ method: 'POST', url: '/api/uploads', payload: body.payload, headers: { ...body.headers, cookie: alice.cookie } });
  }

  it('copies the era photos into the bucket once', async () => {
    const photos = [...bucket.objects.keys()].filter((key) => key.startsWith('era-'));
    expect(photos).toContain('era-1950s-diner.jpg');
    expect(bucket.objects.get('era-1950s-diner.jpg')?.type).toBe('image/jpeg');

    const puts = bucket.requests.filter((r) => r.method === 'PUT').length;
    await seedEraPhotos(app.ctx.db, { sourceDir: testConfig().eraPhotoDir, storage: app.ctx.storage }, app.ctx.ai.bots);
    expect(bucket.requests.filter((r) => r.method === 'PUT').length).toBe(puts);
  });

  it('saves uploads to the bucket and redirects to its public URL', async () => {
    const res = await upload();
    expect(res.statusCode, res.body).toBe(201);
    const { url } = res.json() as { url: string };
    const key = url.slice('/uploads/'.length);
    expect(bucket.objects.get(key)?.body.equals(TINY_PNG)).toBe(true);

    const file = await app.inject({ method: 'GET', url });
    expect(file.statusCode).toBe(302);
    expect(file.headers.location).toBe(`${PUBLIC_URL}/${key}`);
    expect((await app.inject({ method: 'GET', url: '/uploads/%2e%2e' })).statusCode).toBe(404);
  });

  it('lets pages load media from the bucket', async () => {
    const csp = String((await app.inject({ method: 'GET', url: '/api/health' })).headers['content-security-policy']);
    expect(csp).toContain(`img-src 'self' data: blob: https://i.ytimg.com ${PUBLIC_URL}`);
    expect(csp).toContain(`media-src 'self' blob: ${PUBLIC_URL}`);
  });

  it('deletes the object when its message is deleted', async () => {
    const uploaded = (await upload()).json() as { id: string; url: string };
    const created = await as(app, alice).post('/api/rooms', { topic: 'Pictures', kind: 'general' });
    expect(created.statusCode, created.body).toBe(201);
    const room = created.json().room;
    const message = (await as(app, alice).post(`/api/rooms/${room.id}/messages`, { kind: 'attachment', uploadId: uploaded.id })).json()
      .message as ChatMessage;
    const key = uploaded.url.slice('/uploads/'.length);
    expect(bucket.objects.has(key)).toBe(true);
    expect((await as(app, alice).delete(`/api/messages/${message.id}`)).statusCode).toBe(204);
    expect(bucket.objects.has(key)).toBe(false);
  });

  it("refuses an upload the bucket won't take, with a reason", async () => {
    bucket.failures = [403];
    const res = await upload();
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toBe("We couldn't save that file just now. Try again in a moment.");
  });

  it('reports health', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });
});
