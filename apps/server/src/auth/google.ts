import { createHash, randomBytes } from 'node:crypto';
import type { GoogleConfig } from '../config';

/**
 * Sign in with Google, using OpenID Connect's authorization code flow with PKCE.
 * The browser goes to Google and comes back to /api/auth/google/callback with a
 * code, which the server trades for an ID token directly with Google.
 */

export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

/** How long someone has to finish signing in at Google, and to pick a username afterwards. */
const FLOW_TTL_MS = 10 * 60 * 1000;
const SIGNUP_TTL_MS = 30 * 60 * 1000;
/** Abandoned attempts are pruned; past this many, the oldest go first. */
const MAX_ENTRIES = 10_000;

export interface GoogleProfile {
  /** Google's stable account ID (the "sub" claim). Email addresses can change; this can't. */
  id: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
}

/** Trades an authorization code for Google's ID token (a JWT). Tests swap this out. */
export type GoogleCodeExchange = (input: { code: string; codeVerifier: string; config: GoogleConfig }) => Promise<string>;

export const exchangeGoogleCode: GoogleCodeExchange = async ({ code, codeVerifier, config }) => {
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      code,
      code_verifier: codeVerifier,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: 'authorization_code',
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await response.json().catch(() => null)) as { id_token?: unknown; error?: unknown } | null;
  if (!response.ok || typeof body?.id_token !== 'string') {
    const reason = typeof body?.error === 'string' ? `: ${body.error}` : '';
    throw new Error(`Google's token exchange failed (${response.status}${reason})`);
  }
  return body.id_token;
};

/**
 * Reads the claims of an ID token that came straight from Google's token endpoint.
 * Its signature isn't checked: the token arrived over HTTPS directly from Google, in
 * exchange for the client secret, which Google's OpenID Connect guide says is enough.
 * The claims still are: who issued it, who it's for, that it hasn't expired, and the nonce.
 */
export function readIdToken(idToken: string, expected: { clientId: string; nonce: string; now: number }): GoogleProfile {
  const payload = idToken.split('.')[1];
  if (!payload) throw new Error('The ID token is malformed');
  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    throw new Error('The ID token is malformed');
  }
  if (typeof claims.iss !== 'string' || !GOOGLE_ISSUERS.has(claims.iss)) throw new Error('The ID token is from the wrong issuer');
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audience.includes(expected.clientId)) throw new Error('The ID token is for another app');
  // A minute's leeway for clocks that disagree.
  if (typeof claims.exp !== 'number' || claims.exp * 1000 + 60_000 < expected.now) throw new Error('The ID token has expired');
  if (claims.nonce !== expected.nonce) throw new Error("The ID token's nonce doesn't match");
  if (typeof claims.sub !== 'string' || claims.sub.length === 0) throw new Error('The ID token has no subject');
  return {
    id: claims.sub,
    email: typeof claims.email === 'string' ? claims.email : '',
    emailVerified: claims.email_verified === true || claims.email_verified === 'true',
    name: typeof claims.name === 'string' && claims.name.trim() ? claims.name.trim() : null,
  };
}

/** One trip to Google and back, kept by its state value. */
export interface GoogleFlow {
  codeVerifier: string;
  nonce: string;
  /** Where to go afterwards. */
  next: string;
  /** Set when a signed-in user is connecting Google to their account rather than signing in. */
  linkUserId: string | null;
}

/** Someone new to Chat It who signed in with Google and still has to pick a username. */
export interface PendingSignup {
  profile: GoogleProfile;
  next: string;
}

const randomToken = () => randomBytes(32).toString('base64url');

/** Expiring entries, oldest first. */
class ExpiringMap<T> {
  private entries = new Map<string, { value: T; expiresAt: number }>();
  constructor(
    private readonly ttlMs: number,
    private readonly now: () => number,
  ) {}

  set(key: string, value: T) {
    const now = this.now();
    for (const [oldKey, entry] of this.entries) {
      if (entry.expiresAt > now && this.entries.size < MAX_ENTRIES) break;
      this.entries.delete(oldKey);
    }
    this.entries.set(key, { value, expiresAt: now + this.ttlMs });
  }

  get(key: string | undefined): T | null {
    if (!key) return null;
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return null;
    }
    return entry.value;
  }

  delete(key: string | undefined) {
    if (key) this.entries.delete(key);
  }
}

/**
 * Google sign-in for one server. Attempts in progress live in memory: they last
 * minutes, and the app runs as a single instance. After a restart, people just
 * click "Continue with Google" again.
 */
export class GoogleSignIn {
  private readonly flows: ExpiringMap<GoogleFlow>;
  private readonly signups: ExpiringMap<PendingSignup>;

  constructor(
    readonly config: GoogleConfig,
    private readonly exchange: GoogleCodeExchange = exchangeGoogleCode,
    private readonly now: () => number = Date.now,
  ) {
    this.flows = new ExpiringMap(FLOW_TTL_MS, now);
    this.signups = new ExpiringMap(SIGNUP_TTL_MS, now);
  }

  readonly flowTtlSeconds = FLOW_TTL_MS / 1000;
  readonly signupTtlSeconds = SIGNUP_TTL_MS / 1000;

  /** Starts a trip to Google. The state goes in a cookie too, so only this browser can finish it. */
  start(options: { next: string; linkUserId: string | null }): { state: string; url: string } {
    const state = randomToken();
    const codeVerifier = randomToken();
    const nonce = randomToken();
    this.flows.set(state, { codeVerifier, nonce, ...options });
    const url = new URL(GOOGLE_AUTH_URL);
    url.search = new URLSearchParams({
      client_id: this.config.clientId,
      redirect_uri: this.config.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
      code_challenge: createHash('sha256').update(codeVerifier).digest('base64url'),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString();
    return { state, url: url.toString() };
  }

  /** The attempt for this state, which can be used only once. */
  takeFlow(state: string | undefined): GoogleFlow | null {
    const flow = this.flows.get(state);
    this.flows.delete(state);
    return flow;
  }

  async profileFor(flow: GoogleFlow, code: string): Promise<GoogleProfile> {
    const idToken = await this.exchange({ code, codeVerifier: flow.codeVerifier, config: this.config });
    return readIdToken(idToken, { clientId: this.config.clientId, nonce: flow.nonce, now: this.now() });
  }

  addSignup(signup: PendingSignup): string {
    const token = randomToken();
    this.signups.set(token, signup);
    return token;
  }

  signup(token: string | undefined): PendingSignup | null {
    return this.signups.get(token);
  }

  finishSignup(token: string | undefined) {
    this.signups.delete(token);
  }
}
