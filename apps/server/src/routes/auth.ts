import {
  changePasswordSchema,
  loginSchema,
  registerSchema,
  setPasswordSchema,
  updatePreferencesSchema,
} from '@chatit/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { clearSessionCookie, requireUser, startSession } from '../auth/hooks';
import { hashPassword, verifyAgainstDummy, verifyPassword } from '../auth/password';
import { deleteSession, deleteUserSessions, SESSION_COOKIE, toSessionUser } from '../auth/sessions';
import type { AppContext } from '../context';
import { users } from '../db/schema';
import { first, toMe } from '../lib/dto';
import { badRequest, conflict, isUniqueViolation, parse, unauthorized } from '../lib/errors';
import { isAcceptableName } from '../moderation/filter';
import { storeMedia } from '../services/media';
import { findUserByUsername } from '../services/users';

const authRateLimit = { rateLimit: { max: 10, timeWindow: '1 minute' } };

export function authRoutes(app: FastifyInstance, ctx: AppContext) {
  app.post('/api/auth/register', { config: authRateLimit }, async (request, reply) => {
    const input = parse(registerSchema, request.body);
    if (!isAcceptableName(input.username)) throw badRequest("That username isn't allowed");
    const passwordHash = await hashPassword(input.password);
    let user;
    try {
      user = first(
        await ctx.db
          .insert(users)
          .values({ username: input.username, email: input.email.toLowerCase(), passwordHash })
          .returning(),
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict('That username or email is already taken');
      throw error;
    }
    await startSession(ctx, reply, user.id);
    return reply.code(201).send({ user: toMe(toSessionUser(user)) });
  });

  app.post('/api/auth/login', { config: authRateLimit }, async (request, reply) => {
    const input = parse(loginSchema, request.body);
    const user = await findUserByUsername(ctx.db, input.username);
    const valid = user?.passwordHash
      ? await verifyPassword(user.passwordHash, input.password)
      : await verifyAgainstDummy(input.password);
    if (user && user.passwordHash === null) {
      throw unauthorized('This account signs in with Google. Use “Continue with Google” instead.');
    }
    // AI characters have no usable password, but refuse them outright too.
    if (!user || !valid || user.botKey !== null) throw unauthorized('Wrong username or password');
    await startSession(ctx, reply, user.id);
    return { user: toMe(toSessionUser(user)) };
  });

  app.post('/api/auth/logout', async (request, reply) => {
    await deleteSession(ctx.db, request.cookies[SESSION_COOKIE]);
    clearSessionCookie(reply);
    return reply.code(204).send();
  });

  app.get('/api/auth/me', async (request) => ({ user: toMe(requireUser(request)) }));

  app.patch('/api/me', async (request) => {
    const me = requireUser(request);
    const changes = parse(updatePreferencesSchema, request.body);
    if (Object.keys(changes).length === 0) return { user: toMe(me) };
    const updated = first(await ctx.db.update(users).set(changes).where(eq(users.id, me.id)).returning());
    return { user: toMe(toSessionUser(updated)) };
  });

  app.post('/api/me/password', { config: authRateLimit }, async (request, reply) => {
    const me = requireUser(request);
    const [row] = await ctx.db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, me.id));
    // Changing a password needs the current one. Accounts made with Google can add one without.
    let input: { newPassword: string };
    if (row?.passwordHash) {
      const change = parse(changePasswordSchema, request.body);
      if (!(await verifyPassword(row.passwordHash, change.currentPassword))) {
        throw badRequest('Your current password is incorrect');
      }
      input = change;
    } else {
      input = parse(setPasswordSchema, request.body);
    }
    await ctx.db
      .update(users)
      .set({ passwordHash: await hashPassword(input.newPassword) })
      .where(eq(users.id, me.id));
    // Sign out every other device, then start a fresh session here.
    await deleteUserSessions(ctx.db, me.id);
    await startSession(ctx, reply, me.id);
    return reply.code(204).send();
  });

  app.post('/api/me/avatar', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request) => {
    const me = requireUser(request);
    const file = await request.file();
    if (!file) throw badRequest('Choose an image to upload');
    const upload = await storeMedia(ctx, me, await file.toBuffer(), {
      allow: ['image'],
      maxImageBytes: ctx.config.maxAvatarBytes,
      maxVideoBytes: 0,
    });
    const avatarKey = upload.url.slice('/uploads/'.length);
    const updated = first(await ctx.db.update(users).set({ avatarKey }).where(eq(users.id, me.id)).returning());
    return { user: toMe(toSessionUser(updated)) };
  });
}
