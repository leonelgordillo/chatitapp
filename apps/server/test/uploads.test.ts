import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, createTestApp, multipart, registerUser, TINY_PNG, type TestUser } from './helpers';

let app: FastifyInstance;
let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
  app = await createTestApp();
  alice = await registerUser(app);
  bob = await registerUser(app);
});
afterAll(async () => {
  await app.close();
});

function upload(who: TestUser | null, filename: string, content: Buffer, contentType?: string, url = '/api/uploads') {
  const body = multipart(filename, content, contentType);
  return app.inject({
    method: 'POST',
    url,
    payload: body.payload,
    headers: { ...body.headers, ...(who ? { cookie: who.cookie } : {}) },
  });
}

describe('uploads', () => {
  it('stores images under a random name and serves them safely', async () => {
    const res = await upload(alice, '../../../evil.png', TINY_PNG, 'image/png');
    expect(res.statusCode, res.body).toBe(201);
    const uploaded = res.json();
    expect(uploaded).toMatchObject({ kind: 'image', mime: 'image/png' });
    expect(uploaded.url).toMatch(/^\/uploads\/[0-9a-f-]{36}\.png$/);

    const file = await app.inject({ method: 'GET', url: uploaded.url });
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(file.rawPayload.equals(TINY_PNG)).toBe(true);
  });

  it('detects the real file type instead of trusting the client', async () => {
    const fakePng = await upload(alice, 'cat.png', Buffer.from('<html><script>alert(1)</script></html>'), 'image/png');
    expect(fakePng.statusCode).toBe(415);

    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect((await upload(alice, 'icon.svg', svg, 'image/svg+xml')).statusCode).toBe(415);
  });

  it('enforces size limits', async () => {
    const big = Buffer.concat([TINY_PNG, Buffer.alloc(1024 * 1024 + 10)]);
    expect((await upload(alice, 'big.png', big, 'image/png')).statusCode).toBe(413);
  });

  it('requires a session', async () => {
    expect((await upload(null, 'cat.png', TINY_PNG, 'image/png')).statusCode).toBe(401);
  });

  it("only lets the uploader attach their own files", async () => {
    const uploaded = (await upload(alice, 'cat.png', TINY_PNG, 'image/png')).json();
    const room = (await as(app, bob).post('/api/rooms', { topic: 'Pics', kind: 'general' })).json().room;

    const stolen = await as(app, bob).post(`/api/rooms/${room.id}/messages`, { kind: 'attachment', uploadId: uploaded.id });
    expect(stolen.statusCode).toBe(400);

    const own = await as(app, alice).post(`/api/rooms/${room.id}/messages`, { kind: 'attachment', uploadId: uploaded.id });
    expect(own.statusCode).toBe(201);
    expect(own.json().message).toMatchObject({ kind: 'image', attachment: { url: uploaded.url, mime: 'image/png' } });
  });

  it('does not serve files outside the upload folder', async () => {
    for (const path of ['/uploads/../package.json', '/uploads/..%2f..%2fpackage.json', '/uploads/%2e%2e/.env']) {
      const res = await app.inject({ method: 'GET', url: path });
      expect([403, 404]).toContain(res.statusCode);
      expect(res.body).not.toContain('"dependencies"');
    }
  });

  it('sets avatars', async () => {
    const res = await upload(alice, 'me.png', TINY_PNG, 'image/png', '/api/me/avatar');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().user.avatarUrl).toMatch(/^\/uploads\/.+\.png$/);
  });
});
