import { createHash } from 'node:crypto';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GoogleCodeExchange } from '../src/auth/google';
import { configFromEnv } from '../src/config';
import { as, createTestApp, registerUser, sessionCookie, uniqueName } from './helpers';

const CLIENT_ID = 'chatit-test.apps.googleusercontent.com';
const REDIRECT_URI = 'http://localhost:5173/api/auth/google/callback';

/** What Google would put in the ID token for each code, and the PKCE challenge it was issued for. */
const codes = new Map<string, { claims: Record<string, unknown>; challenge: string }>();
let failExchange = false;

const unsignedJwt = (claims: Record<string, unknown>) =>
  [{ alg: 'RS256', typ: 'JWT' }, claims].map((part) => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.') + '.sig';

/** Stands in for Google's token endpoint, checking the PKCE verifier like Google does. */
const googleExchange: GoogleCodeExchange = async ({ code, codeVerifier, config }) => {
  if (failExchange) throw new Error("Google's token exchange failed (400: invalid_grant)");
  const issued = codes.get(code);
  codes.delete(code);
  if (!issued) throw new Error('unknown code');
  expect(createHash('sha256').update(codeVerifier).digest('base64url')).toBe(issued.challenge);
  expect(config.redirectUri).toBe(REDIRECT_URI);
  return unsignedJwt(issued.claims);
};

let app: FastifyInstance;

beforeAll(async () => {
  app = await createTestApp({ google: { clientId: CLIENT_ID, clientSecret: 'shh', redirectUri: REDIRECT_URI } }, { googleExchange });
});
afterAll(async () => {
  await app.close();
});

let counter = 0;
const newGoogleUser = (name = 'Ada Lovelace') => {
  const n = ++counter;
  // Google's IDs are long numbers, unrelated to the email address.
  return { sub: `10${n}${Math.floor(Math.random() * 1e12)}`, email: `person${n}.${Date.now()}@gmail.com`, email_verified: true, name };
};

const cookieValue = (res: LightMyRequestResponse, name: string) => res.cookies.find((c) => c.name === name)?.value;

/** Goes to "Google" and back, as a browser would. Claims override what Google says about the person. */
async function viaGoogle(claims: Record<string, unknown>, options: { query?: string; cookie?: string } = {}) {
  const start = await app.inject({
    method: 'GET',
    url: `/api/auth/google${options.query ?? ''}`,
    headers: options.cookie ? { cookie: options.cookie } : {},
  });
  expect(start.statusCode).toBe(302);
  const location = new URL(start.headers.location as string);
  if (location.origin !== 'https://accounts.google.com') return { start, callback: start, location, url: '', cookie: '' };
  const state = location.searchParams.get('state')!;
  const code = `code-${++counter}`;
  codes.set(code, {
    challenge: location.searchParams.get('code_challenge')!,
    claims: {
      iss: 'https://accounts.google.com',
      aud: CLIENT_ID,
      exp: Math.floor(Date.now() / 1000) + 3600,
      nonce: location.searchParams.get('nonce'),
      ...claims,
    },
  });
  const url = `/api/auth/google/callback?state=${encodeURIComponent(state)}&code=${code}`;
  const cookie = [`chatit_google=${cookieValue(start, 'chatit_google')}`, options.cookie].filter(Boolean).join('; ');
  const callback = await app.inject({ method: 'GET', url, headers: { cookie } });
  return { start, callback, location, url, cookie };
}

/** Signs up a new person with Google, start to finish. */
async function googleSignup(claims = newGoogleUser(), username = uniqueName('goog')) {
  const { callback } = await viaGoogle(claims);
  expect(callback.headers.location).toBe('/welcome/google');
  const signupCookie = `chatit_google_signup=${cookieValue(callback, 'chatit_google_signup')}`;
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/google/signup',
    headers: { cookie: signupCookie },
    payload: { username, confirmAge: true },
  });
  expect(res.statusCode, res.body).toBe(201);
  return { claims, username, cookie: sessionCookie(res.cookies), user: res.json().user };
}

const me = async (cookie: string) => (await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } })).json().user;

describe('Google sign-in', () => {
  it('is offered only when the server has a Google client', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/auth/providers' })).json()).toEqual({ google: true });
    const plain = await createTestApp();
    try {
      expect((await plain.inject({ method: 'GET', url: '/api/auth/providers' })).json()).toEqual({ google: false });
      expect((await plain.inject({ method: 'GET', url: '/api/auth/google' })).statusCode).toBe(404);
    } finally {
      await plain.close();
    }
  });

  it('sends people to Google with PKCE, a state and a nonce', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/auth/google' });
    expect(res.statusCode).toBe(302);
    const url = new URL(res.headers.location as string);
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    const params = Object.fromEntries(url.searchParams);
    expect(params).toMatchObject({
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: 'openid email profile',
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    expect(params.state).toMatch(/^[\w-]{43}$/);
    expect(params.nonce).toMatch(/^[\w-]{43}$/);
    expect(params.code_challenge).toMatch(/^[\w-]{43}$/);
    expect(params).not.toHaveProperty('client_secret');

    const cookie = res.cookies.find((c) => c.name === 'chatit_google');
    expect(cookie).toMatchObject({ value: params.state, httpOnly: true, sameSite: 'Lax', path: '/api/auth/google' });
  });

  it('has new people pick a username and confirm their age, then signs them in', async () => {
    const claims = newGoogleUser('Grace Hopper');
    const { callback } = await viaGoogle(claims);
    expect(callback.statusCode).toBe(302);
    expect(callback.headers.location).toBe('/welcome/google');
    expect(cookieValue(callback, 'chatit_session')).toBeUndefined();
    const signupCookie = `chatit_google_signup=${cookieValue(callback, 'chatit_google_signup')}`;

    const pending = await app.inject({ method: 'GET', url: '/api/auth/google/signup', headers: { cookie: signupCookie } });
    expect(pending.json()).toEqual({ email: claims.email, suggestedUsername: 'Grace_Hopper' });

    const post = (payload: object) =>
      app.inject({ method: 'POST', url: '/api/auth/google/signup', headers: { cookie: signupCookie }, payload });
    const noAge = await post({ username: uniqueName('grace') });
    expect(noAge.statusCode).toBe(400);
    expect(noAge.json().error).toBe('You must be 13 or older to use Chat It');
    const taken = await registerUser(app);
    expect((await post({ username: taken.user.username.toUpperCase(), confirmAge: true })).statusCode).toBe(409);

    const username = uniqueName('grace');
    const created = await post({ username, confirmAge: true });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      user: { username, email: claims.email, hasPassword: false, googleConnected: true },
      next: '/rooms',
    });
    expect(created.body).not.toContain(claims.sub);
    expect((await me(sessionCookie(created.cookies))).username).toBe(username);

    // The sign-up can't be used twice.
    expect((await post({ username: uniqueName('again'), confirmAge: true })).statusCode).toBe(404);
  });

  it('signs returning people straight in, and takes them where they were going', async () => {
    const { claims, username } = await googleSignup();
    const { callback } = await viaGoogle(claims, { query: '?next=%2Fr%2FRoomAAAAAA' });
    expect(callback.headers.location).toBe('/r/RoomAAAAAA');
    expect((await me(sessionCookie(callback.cookies))).username).toBe(username);

    const offsite = await viaGoogle(claims, { query: '?next=%2F%2Fevil.example' });
    expect(offsite.callback.headers.location).toBe('/rooms');
  });

  it('keeps where new people were going while they pick a username', async () => {
    const { callback } = await viaGoogle(newGoogleUser(), { query: '?next=%2Fr%2FRoomAAAAAA' });
    expect(callback.headers.location).toBe('/welcome/google?next=%2Fr%2FRoomAAAAAA');
  });

  it('tells Google-only accounts to use Google when they try a password', async () => {
    const { username } = await googleSignup();
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username, password: 'password123' } });
    expect(res.statusCode).toBe(401);
    expect(res.json().error).toBe('This account signs in with Google. Use “Continue with Google” instead.');
  });

  it('suggests a username that is free', async () => {
    const first = await googleSignup(newGoogleUser('Taken Name'), 'Taken_Name');
    expect(first.username).toBe('Taken_Name');
    const { callback } = await viaGoogle(newGoogleUser('Taken Name'));
    const cookie = `chatit_google_signup=${cookieValue(callback, 'chatit_google_signup')}`;
    const pending = await app.inject({ method: 'GET', url: '/api/auth/google/signup', headers: { cookie } });
    expect(pending.json().suggestedUsername).toMatch(/^Taken_Name\d{4}$/);
  });

  it('refuses a callback this browser did not start, or one used before', async () => {
    const start = await app.inject({ method: 'GET', url: '/api/auth/google' });
    const state = new URL(start.headers.location as string).searchParams.get('state')!;
    const forged = await app.inject({ method: 'GET', url: `/api/auth/google/callback?state=${state}&code=x` });
    expect(forged.headers.location).toBe('/login?google_error=expired');
    expect(cookieValue(forged, 'chatit_session')).toBeUndefined();

    const claims = newGoogleUser();
    const first = await viaGoogle(claims);
    expect(first.callback.headers.location).toBe('/welcome/google');
    const replay = await app.inject({ method: 'GET', url: first.url, headers: { cookie: first.cookie } });
    expect(replay.headers.location).toBe('/login?google_error=expired');
  });

  it('sends people back with a reason when Google says no or the token is wrong', async () => {
    const start = await app.inject({ method: 'GET', url: '/api/auth/google?next=%2Ffriends' });
    const state = new URL(start.headers.location as string).searchParams.get('state')!;
    const cancelled = await app.inject({
      method: 'GET',
      url: `/api/auth/google/callback?state=${state}&error=access_denied`,
      headers: { cookie: `chatit_google=${state}` },
    });
    expect(cancelled.headers.location).toBe('/login?next=%2Ffriends&google_error=cancelled');

    const wrongNonce = await viaGoogle({ ...newGoogleUser(), nonce: 'replayed' });
    expect(wrongNonce.callback.headers.location).toBe('/login?google_error=failed');
    const otherApp = await viaGoogle({ ...newGoogleUser(), aud: 'someone-else.apps.googleusercontent.com' });
    expect(otherApp.callback.headers.location).toBe('/login?google_error=failed');
    const expired = await viaGoogle({ ...newGoogleUser(), exp: Math.floor(Date.now() / 1000) - 600 });
    expect(expired.callback.headers.location).toBe('/login?google_error=failed');

    failExchange = true;
    try {
      const failed = await viaGoogle(newGoogleUser());
      expect(failed.callback.headers.location).toBe('/login?google_error=failed');
    } finally {
      failExchange = false;
    }
  });

  it('turns away Google accounts without a verified email', async () => {
    const { callback } = await viaGoogle({ ...newGoogleUser(), email_verified: false });
    expect(callback.headers.location).toBe('/login?google_error=unverified');
  });

  it("doesn't take over an account that already uses the email", async () => {
    const owner = await registerUser(app);
    const { callback } = await viaGoogle({ ...newGoogleUser(), email: owner.user.email.toUpperCase() });
    expect(callback.headers.location).toBe('/login?google_error=email_taken');
    expect(cookieValue(callback, 'chatit_session')).toBeUndefined();
    expect((await me(owner.cookie)).googleConnected).toBe(false);
  });
});

describe('Connecting Google to an account', () => {
  it('lets a signed-in user connect Google, then sign in with it', async () => {
    const alice = await registerUser(app);
    const google = newGoogleUser();
    const { start, callback } = await viaGoogle(google, { query: '?link=1', cookie: alice.cookie });
    expect(new URL(start.headers.location as string).origin).toBe('https://accounts.google.com');
    expect(callback.headers.location).toBe(`/u/${alice.user.username}?google=connected`);
    expect(await me(alice.cookie)).toMatchObject({ googleConnected: true, hasPassword: true });

    const again = await viaGoogle(google);
    expect((await me(sessionCookie(again.callback.cookies))).username).toBe(alice.user.username);
  });

  it("won't connect a Google account that belongs to someone else", async () => {
    const owner = await googleSignup();
    const bob = await registerUser(app);
    const { callback } = await viaGoogle(owner.claims, { query: '?link=1', cookie: bob.cookie });
    expect(callback.headers.location).toBe(`/u/${bob.user.username}?google_error=already_connected`);
    expect((await me(bob.cookie)).googleConnected).toBe(false);
  });

  it('asks people to sign in before connecting', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/auth/google?link=1' });
    expect(res.headers.location).toBe('/login');
  });

  it('needs a password before Google can be disconnected', async () => {
    const { cookie, username } = await googleSignup();
    const disconnect = () => app.inject({ method: 'DELETE', url: '/api/me/google', headers: { cookie } });
    const refused = await disconnect();
    expect(refused.statusCode).toBe(400);
    expect(refused.json().error).toBe('Set a password first, so you can still sign in without Google');

    // Google-only accounts add a password without a current one.
    const set = await as(app, { cookie } as never).post('/api/me/password', { newPassword: 'a-new-password' });
    expect(set.statusCode, set.body).toBe(204);
    const cookieAfter = sessionCookie(set.cookies);
    const res = await app.inject({ method: 'DELETE', url: '/api/me/google', headers: { cookie: cookieAfter } });
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ googleConnected: false, hasPassword: true });

    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username, password: 'a-new-password' } });
    expect(login.statusCode).toBe(200);
  });

  it('still needs the current password to change one', async () => {
    const alice = await registerUser(app);
    const res = await app.inject({
      method: 'POST',
      url: '/api/me/password',
      headers: { cookie: alice.cookie },
      payload: { newPassword: 'another-password' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('Enter your current password');
  });
});

describe('Google configuration', () => {
  it('is off without a client, needs both halves, and sends people back to the app', () => {
    expect(configFromEnv({}).google).toBeNull();
    expect(() => configFromEnv({ GOOGLE_CLIENT_ID: 'id' })).toThrow('Google sign-in needs both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET');
    const google = { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' };
    expect(configFromEnv(google).google).toEqual({
      clientId: 'id',
      clientSecret: 'secret',
      redirectUri: 'http://localhost:5173/api/auth/google/callback',
    });
    const render = { ...google, RENDER: 'true', RENDER_EXTERNAL_URL: 'https://chatit.onrender.com' };
    expect(configFromEnv(render).google?.redirectUri).toBe('https://chatit.onrender.com/api/auth/google/callback');
    // The first of several origins, without a trailing slash.
    expect(configFromEnv({ ...render, APP_ORIGIN: 'https://chat.example.com/, https://chatit.onrender.com' }).google?.redirectUri).toBe(
      'https://chat.example.com/api/auth/google/callback',
    );
    expect(configFromEnv({ ...google, GOOGLE_REDIRECT_URI: 'https://auth.example.com/cb' }).google?.redirectUri).toBe(
      'https://auth.example.com/cb',
    );
  });
});
