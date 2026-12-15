import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Config } from '../config';
import type { AppContext } from '../context';
import { unauthorized } from '../lib/errors';
import { createSession, SESSION_COOKIE, validateSession, type SessionUser } from './sessions';

/**
 * Sessions live in an httpOnly cookie, which page scripts can't read. The 2019
 * app kept JWTs in sessionStorage, where any XSS could steal them, and sent the
 * refresh token on every request.
 */
export function setSessionCookie(reply: FastifyReply, config: Config, token: string, expiresAt: Date) {
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.env === 'production',
    expires: expiresAt,
  });
}

export function clearSessionCookie(reply: FastifyReply) {
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
}

export async function startSession(ctx: AppContext, reply: FastifyReply, userId: string) {
  const { token, expiresAt } = await createSession(ctx.db, userId, ctx.config.sessionTtlMs);
  setSessionCookie(reply, ctx.config, token, expiresAt);
}

/** Resolves request.user from the session cookie on every /api request. */
export function registerSessionHook(app: FastifyInstance, ctx: AppContext) {
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith('/api/')) return;
    const token = request.cookies[SESSION_COOKIE];
    if (!token) return;
    const session = await validateSession(ctx.db, token, ctx.config.sessionTtlMs);
    if (!session) {
      clearSessionCookie(reply);
      return;
    }
    request.user = session.user;
    if (session.renewed) setSessionCookie(reply, ctx.config, token, session.expiresAt);
  });
}

export function requireUser(request: FastifyRequest): SessionUser {
  if (!request.user) throw unauthorized();
  return request.user;
}
