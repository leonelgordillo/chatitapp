import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, createTestApp, registerUser, sessionCookie, uniqueName, WEB_ORIGIN } from './helpers';

let app: FastifyInstance;

beforeAll(async () => {
  app = await createTestApp();
});
afterAll(async () => {
  await app.close();
});

describe('registration', () => {
  it('creates the account and starts an httpOnly session', async () => {
    const username = uniqueName('Reg');
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username, email: `${username}@example.com`, password: 'password123', confirmAge: true },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().user.username).toBe(username);

    const cookie = res.cookies.find((c) => c.name === 'chatit_session');
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe('Lax');

    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: sessionCookie(res.cookies) } });
    expect(me.json().user.username).toBe(username);
  });

  it('never returns password hashes', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: uniqueName('hash'), email: `${uniqueName('h')}@example.com`, password: 'password123', confirmAge: true },
    });
    // hasPassword says whether there is one; the hash itself never leaves the server.
    expect(res.body).not.toMatch(/passwordHash|password_hash|argon2/i);
  });

  it('treats usernames case-insensitively', async () => {
    const username = uniqueName('Case');
    await registerUser(app, username);
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: username.toUpperCase(), email: `${uniqueName('other')}@example.com`, password: 'password123', confirmAge: true },
    });
    expect(res.statusCode).toBe(409);
  });

  it('validates input on the server, with a readable error', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: '../../etc', email: 'not-an-email', password: 'short' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/username/i);
  });

  it('asks people to confirm they are 13 or older', async () => {
    const username = uniqueName('Kid');
    const payload = { username, email: `${username}@example.com`, password: 'password123' };
    for (const confirmAge of [undefined, false]) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { ...payload, confirmAge } });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('You must be 13 or older to use Chat It');
    }
  });

  it('returns 400 rather than crashing when fields are missing', async () => {
    // 2019: req.body.email.toLowerCase() threw on a missing email.
    const res = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { username: 'nobody' } });
    expect(res.statusCode).toBe(400);
  });
});

describe('login and logout', () => {
  it('logs in case-insensitively and rejects wrong passwords with a generic message', async () => {
    const alice = await registerUser(app, uniqueName('Login'));
    const ok = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: alice.user.username.toLowerCase(), password: alice.password },
    });
    expect(ok.statusCode).toBe(200);

    const wrong = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: alice.user.username, password: 'wrong-password' },
    });
    const unknown = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'nobody-here', password: 'wrong-password' },
    });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json().error).toBe(unknown.json().error);
  });

  it('logout revokes the session on the server, not just in the browser', async () => {
    const bob = await registerUser(app);
    const logout = await as(app, bob).post('/api/auth/logout');
    expect(logout.statusCode).toBe(204);
    // Replaying the old cookie must fail.
    const me = await as(app, bob).get('/api/auth/me');
    expect(me.statusCode).toBe(401);
  });

  it('changing the password signs out other sessions', async () => {
    const carol = await registerUser(app);
    const otherDevice = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: carol.user.username, password: carol.password },
    });
    const otherCookie = sessionCookie(otherDevice.cookies);

    const change = await as(app, carol).post('/api/me/password', {
      currentPassword: carol.password,
      newPassword: 'a-brand-new-password',
    });
    expect(change.statusCode).toBe(204);

    const stale = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: otherCookie } });
    expect(stale.statusCode).toBe(401);

    const fresh = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: sessionCookie(change.cookies) } });
    expect(fresh.statusCode).toBe(200);
  });

  it('updates preferences', async () => {
    const dave = await registerUser(app);
    const res = await as(app, dave).patch('/api/me', { allowInvites: false });
    expect(res.json().user.allowInvites).toBe(false);
  });
});

describe('cross-site protection', () => {
  it('blocks state-changing requests from other origins', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: 'https://evil.example' },
      payload: { username: 'x', password: 'y' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('allows the configured web origin', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: WEB_ORIGIN },
      payload: { username: 'nobody', password: 'wrong-password' },
    });
    expect(res.statusCode).toBe(401);
  });
});

describe('rate limiting', () => {
  it('throttles repeated login attempts', async () => {
    const limited = await createTestApp({ rateLimit: true });
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 12; i++) {
        const res = await limited.inject({
          method: 'POST',
          url: '/api/auth/login',
          payload: { username: 'victim', password: `guess-${i}` },
        });
        statuses.push(res.statusCode);
      }
      expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
      expect(statuses.at(-1)).toBe(429);
    } finally {
      await limited.close();
    }
  });
});
