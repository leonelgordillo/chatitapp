import { messageIdSchema, reportMessageSchema } from '@chatit/shared';
import type { FastifyInstance } from 'fastify';
import { requireUser } from '../auth/hooks';
import type { AppContext } from '../context';
import { notFound, parse } from '../lib/errors';
import { deleteMessage } from '../services/messages';

function messageIdFrom(params: unknown): number {
  const result = messageIdSchema.safeParse((params as { id?: unknown }).id);
  if (!result.success) throw notFound('Message not found');
  return result.data;
}

export function messageRoutes(app: FastifyInstance, ctx: AppContext) {
  /** Authors delete their own messages; room owners can delete any message in their room. */
  app.delete('/api/messages/:id', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (request, reply) => {
    const me = requireUser(request);
    await deleteMessage(ctx, me, messageIdFrom(request.params));
    return reply.code(204).send();
  });

  app.post('/api/messages/:id/report', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
    const me = requireUser(request);
    const { reason } = parse(reportMessageSchema, request.body ?? {});
    await ctx.moderation.report(me, messageIdFrom(request.params), reason);
    return reply.code(204).send();
  });
}
