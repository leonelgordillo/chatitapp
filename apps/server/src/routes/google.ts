import { googleSignupSchema, type AuthProviders, type PendingGoogleSignup } from '@chatit/shared';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { GoogleProfile, GoogleSignIn } from '../auth/google';
import { requireUser, startSession } from '../auth/hooks';
import { toSessionUser } from '../auth/sessions';
import type { AppContext } from '../context';
import type { Db } from '../db/client';
import { users, type UserRow } from '../db/schema';
import { first, toMe } from '../lib/dto';
import { badRequest, conflict, isUniqueViolation, notFound, parse } from '../lib/errors';
import { isAcceptableName } from '../moderation/filter';
import { findUserByUsername } from '../services/users';

/** The state of a trip to Google, so only the browser that started it can finish it. */
const FLOW_COOKIE = 'chatit_google';
/** A new user's Google sign-up, until they pick a username. */
const SIGNUP_COOKIE = 'chatit_google_signup';
const COOKIE_PATH = '/api/auth/google';

/**
 * Why a Google sign-in didn't work, passed to the web app as ?google_error=, which
 * shows a message for each.
 */
export type GoogleError = 'cancelled' | 'expired' | 'failed' | 'unverified' | 'email_taken' | 'already_connected';

const googleRateLimit = { rateLimit: { max: 20, timeWindow: '1 minute' } };

/** Only same-site paths, so ?next= can't send people to another site. */
function safeNext(next: unknown, fallback = '/rooms'): string {
  return typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : fallback;
}

function withParam(path: string, key: string, value: string): string {
  return `${path}${path.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(value)}`;
}

/** Letters, digits, _ and -, 3 to 24 of them, from the person's name or email; a number is added if it's taken. */
async function suggestUsername(db: Db, profile: GoogleProfile): Promise<string> {
  const source = profile.name ?? profile.email.split('@')[0] ?? '';
  let base = source
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 20);
  if (base.length < 3 || !isAcceptableName(base)) base = 'chatter';
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = attempt === 0 ? base : `${base}${Math.floor(Math.random() * 9000) + 1000}`;
    if (!(await findUserByUsername(db, candidate))) return candidate;
  }
  return base;
}

export function googleRoutes(app: FastifyInstance, ctx: AppContext) {
  const cookieOptions = (maxAge: number) => ({
    path: COOKIE_PATH,
    httpOnly: true,
    // Lax still sends the cookie when Google redirects the browser back here.
    sameSite: 'lax' as const,
    secure: ctx.config.env === 'production',
    maxAge,
  });

  const requireGoogle = (): GoogleSignIn => {
    if (!ctx.google) throw notFound('Google sign-in isn\'t set up on this server');
    return ctx.google;
  };

  const findByGoogleId = async (googleId: string): Promise<UserRow | null> => {
    const [user] = await ctx.db.select().from(users).where(eq(users.googleId, googleId)).limit(1);
    return user ?? null;
  };

  app.get('/api/auth/providers', async (): Promise<AuthProviders> => ({ google: ctx.google !== null }));

  // Starts signing in (or, with ?link=1, connecting Google to the signed-in account).
  app.get<{ Querystring: { next?: string; link?: string } }>(
    '/api/auth/google',
    { config: googleRateLimit },
    async (request, reply) => {
      const google = requireGoogle();
      const linking = request.query.link === '1';
      if (linking && !request.user) return reply.redirect('/login', 302);
      const next = linking && request.user ? `/u/${request.user.username}` : safeNext(request.query.next);
      const { state, url } = google.start({ next, linkUserId: linking && request.user ? request.user.id : null });
      reply.setCookie(FLOW_COOKIE, state, cookieOptions(google.flowTtlSeconds));
      return reply.redirect(url, 302);
    },
  );

  // Google sends the browser back here with a code (or an error).
  app.get<{ Querystring: { state?: string; code?: string; error?: string } }>(
    '/api/auth/google/callback',
    { config: googleRateLimit },
    async (request, reply) => {
      const google = requireGoogle();
      const cookieState = request.cookies[FLOW_COOKIE];
      reply.clearCookie(FLOW_COOKIE, { path: COOKIE_PATH });
      const { state, code, error } = request.query;
      const flow = state && cookieState === state ? google.takeFlow(state) : null;

      const fail = (reason: GoogleError, back = '/login'): FastifyReply => {
        const target = back === '/login' && flow && flow.next !== '/rooms' ? withParam('/login', 'next', flow.next) : back;
        return reply.redirect(withParam(target, 'google_error', reason), 302);
      };
      if (!flow) return fail('expired');
      const back = flow.linkUserId ? flow.next : '/login';
      if (error) return fail(error === 'access_denied' ? 'cancelled' : 'failed', back);
      if (!code) return fail('failed', back);

      let profile: GoogleProfile;
      try {
        profile = await google.profileFor(flow, code);
      } catch (err) {
        request.log.warn({ err }, 'Google sign-in failed');
        return fail('failed', back);
      }
      const owner = await findByGoogleId(profile.id);

      // Connecting Google to the account that's signed in.
      if (flow.linkUserId) {
        if (owner && owner.id !== flow.linkUserId) return fail('already_connected', back);
        try {
          await ctx.db.update(users).set({ googleId: profile.id }).where(eq(users.id, flow.linkUserId));
        } catch (err) {
          if (isUniqueViolation(err)) return fail('already_connected', back);
          throw err;
        }
        return reply.redirect(withParam(flow.next, 'google', 'connected'), 302);
      }

      // Someone who has signed in with this Google account before.
      if (owner) {
        await startSession(ctx, reply, owner.id);
        return reply.redirect(flow.next, 302);
      }

      // Someone new. Chat It doesn't verify email addresses, so an account that already
      // uses this email isn't connected automatically: whoever made it might not own the
      // address. Its owner can sign in with their password and connect Google in settings.
      if (!profile.email || !profile.emailVerified) return fail('unverified');
      const [emailOwner] = await ctx.db
        .select({ id: users.id })
        .from(users)
        .where(sql`lower(${users.email}) = ${profile.email.toLowerCase()}`)
        .limit(1);
      if (emailOwner) return fail('email_taken');

      const token = google.addSignup({ profile, next: flow.next });
      reply.setCookie(SIGNUP_COOKIE, token, cookieOptions(google.signupTtlSeconds));
      const welcome = '/welcome/google';
      return reply.redirect(flow.next === '/rooms' ? welcome : withParam(welcome, 'next', flow.next), 302);
    },
  );

  // The new user's Google details, for the page where they pick a username.
  app.get('/api/auth/google/signup', async (request): Promise<PendingGoogleSignup> => {
    const signup = requireGoogle().signup(request.cookies[SIGNUP_COOKIE]);
    if (!signup) throw notFound('That Google sign-up has expired. Try “Continue with Google” again.');
    return { email: signup.profile.email, suggestedUsername: await suggestUsername(ctx.db, signup.profile) };
  });

  // Creates the account: a username, the age check, and the Google details from the callback.
  app.post('/api/auth/google/signup', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    const google = requireGoogle();
    const token = request.cookies[SIGNUP_COOKIE];
    const signup = google.signup(token);
    if (!signup) throw notFound('That Google sign-up has expired. Try “Continue with Google” again.');
    const input = parse(googleSignupSchema, request.body);
    if (!isAcceptableName(input.username)) throw badRequest("That username isn't allowed");
    if (await findUserByUsername(ctx.db, input.username)) throw conflict('That username is already taken');

    let user: UserRow;
    try {
      user = first(
        await ctx.db
          .insert(users)
          .values({
            username: input.username,
            email: signup.profile.email.toLowerCase(),
            passwordHash: null,
            googleId: signup.profile.id,
          })
          .returning(),
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict('That username, email or Google account is already on Chat It');
      throw error;
    }
    google.finishSignup(token);
    reply.clearCookie(SIGNUP_COOKIE, { path: COOKIE_PATH });
    await startSession(ctx, reply, user.id);
    return reply.code(201).send({ user: toMe(toSessionUser(user)), next: signup.next });
  });

  // Disconnects Google. Accounts without a password need one first, or they couldn't sign in.
  app.delete('/api/me/google', async (request) => {
    const me = requireUser(request);
    if (!me.hasPassword) throw badRequest('Set a password first, so you can still sign in without Google');
    const updated = first(await ctx.db.update(users).set({ googleId: null }).where(eq(users.id, me.id)).returning());
    return { user: toMe(toSessionUser(updated)) };
  });
}
