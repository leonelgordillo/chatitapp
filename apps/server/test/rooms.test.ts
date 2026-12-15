import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, createTestApp, registerUser, type TestUser } from './helpers';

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

async function createRoom(who: TestUser, body: Record<string, unknown>) {
  const res = await as(app, who).post('/api/rooms', body);
  expect(res.statusCode, res.body).toBe(201);
  return res.json().room as { id: string; isPrivate: boolean; youtubeId: string | null };
}

describe('rooms', () => {
  it('generates room IDs on the server and ignores client-supplied ones', async () => {
    const room = await createRoom(alice, { topic: 'Hello', kind: 'general', id: '../../tmp', roomID: 'abc' });
    expect(room.id).toMatch(/^[A-Za-z0-9]{10}$/);
  });

  it('never exposes room password hashes', async () => {
    await createRoom(alice, { topic: 'Secret', kind: 'general', password: 'letmein' });
    const res = await as(app, bob).get('/api/rooms');
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toMatch(/argon2|password/i);
    expect(res.json().rooms.some((r: { isPrivate: boolean }) => r.isPrivate)).toBe(true);
  });

  it('stores only a YouTube video ID for YouTube rooms', async () => {
    const room = await createRoom(alice, {
      topic: 'Watch party',
      kind: 'youtube',
      youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42',
    });
    expect(room.youtubeId).toBe('dQw4w9WgXcQ');

    const bad = await as(app, alice).post('/api/rooms', {
      topic: 'XSS',
      kind: 'youtube',
      youtubeUrl: 'javascript:alert(document.cookie)',
    });
    expect(bad.statusCode).toBe(400);
  });

  it('returns 404 for unknown or malformed room IDs', async () => {
    expect((await as(app, alice).get('/api/rooms/AAAAAAAAAA')).statusCode).toBe(404);
    expect((await as(app, alice).get('/api/rooms/..%2F..%2Fetc')).statusCode).toBe(404);
  });

  it('requires a session', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/rooms' });
    expect(res.statusCode).toBe(401);
  });
});

describe('password-protected rooms', () => {
  it('enforces the password on the server for reading and posting', async () => {
    const room = await createRoom(alice, { topic: 'Members only', kind: 'general', password: 'letmein' });

    const details = await as(app, bob).get(`/api/rooms/${room.id}`);
    expect(details.json().room.hasAccess).toBe(false);

    // 2019: the password was only checked by an Angular route guard; the API served everything.
    expect((await as(app, bob).get(`/api/rooms/${room.id}/messages`)).statusCode).toBe(403);
    expect((await as(app, bob).post(`/api/rooms/${room.id}/messages`, { kind: 'text', body: 'hi' })).statusCode).toBe(403);

    expect((await as(app, bob).post(`/api/rooms/${room.id}/join`, { password: 'wrong' })).statusCode).toBe(403);
    const join = await as(app, bob).post(`/api/rooms/${room.id}/join`, { password: 'letmein' });
    expect(join.statusCode).toBe(200);
    expect(join.json().room.hasAccess).toBe(true);

    expect((await as(app, bob).get(`/api/rooms/${room.id}/messages`)).statusCode).toBe(200);
  });

  it('lets the owner in without a password', async () => {
    const room = await createRoom(alice, { topic: 'Mine', kind: 'general', password: 'letmein' });
    expect((await as(app, alice).get(`/api/rooms/${room.id}`)).json().room.hasAccess).toBe(true);
  });
});

describe('messages', () => {
  it('pages history newest-first and returns each page oldest-first', async () => {
    const room = await createRoom(alice, { topic: 'Paging', kind: 'general' });
    for (let i = 1; i <= 7; i++) {
      const res = await as(app, alice).post(`/api/rooms/${room.id}/messages`, { kind: 'text', body: `message ${i}` });
      expect(res.statusCode).toBe(201);
    }

    const page1 = (await as(app, bob).get(`/api/rooms/${room.id}/messages?limit=5`)).json();
    expect(page1.hasMore).toBe(true);
    expect(page1.messages.map((m: { body: string }) => m.body)).toEqual([
      'message 3',
      'message 4',
      'message 5',
      'message 6',
      'message 7',
    ]);

    const oldest = page1.messages[0].id;
    const page2 = (await as(app, bob).get(`/api/rooms/${room.id}/messages?limit=5&before=${oldest}`)).json();
    expect(page2.hasMore).toBe(false);
    expect(page2.messages.map((m: { body: string }) => m.body)).toEqual(['message 1', 'message 2']);
  });

  it('takes the author from the session, not the request body', async () => {
    const room = await createRoom(alice, { topic: 'Spoof', kind: 'general' });
    const res = await as(app, bob).post(`/api/rooms/${room.id}/messages`, {
      kind: 'text',
      body: 'hello',
      user: alice.user.username,
      author: alice.user,
    });
    expect(res.json().message.author.username).toBe(bob.user.username);
  });

  it('rejects YouTube messages that are not YouTube links', async () => {
    const room = await createRoom(alice, { topic: 'Links', kind: 'general' });
    const evil = await as(app, alice).post(`/api/rooms/${room.id}/messages`, {
      kind: 'youtube',
      url: 'javascript:alert(1)//youtube.com/watch?v=dQw4w9WgXcQ',
    });
    expect(evil.statusCode).toBe(400);

    const ok = await as(app, alice).post(`/api/rooms/${room.id}/messages`, {
      kind: 'youtube',
      url: 'https://youtu.be/dQw4w9WgXcQ',
    });
    expect(ok.json().message).toMatchObject({ kind: 'youtube', youtubeId: 'dQw4w9WgXcQ' });
  });

  it('rejects empty and oversized messages', async () => {
    const room = await createRoom(alice, { topic: 'Limits', kind: 'general' });
    expect((await as(app, alice).post(`/api/rooms/${room.id}/messages`, { kind: 'text', body: '   ' })).statusCode).toBe(400);
    const huge = await as(app, alice).post(`/api/rooms/${room.id}/messages`, { kind: 'text', body: 'x'.repeat(4001) });
    expect(huge.statusCode).toBe(400);
  });
});
