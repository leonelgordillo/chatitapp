import type { FastifyInstance } from 'fastify';
import { requireUser } from '../auth/hooks';
import type { AppContext } from '../context';
import { badRequest } from '../lib/errors';
import { storeMedia } from '../services/media';

export function uploadRoutes(app: FastifyInstance, ctx: AppContext) {
  /** Stores a file; the client then sends a message that references the returned upload ID. */
  app.post('/api/uploads', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
    const me = requireUser(request);
    const file = await request.file();
    if (!file) throw badRequest('Choose a file to upload');
    const upload = await storeMedia(ctx, me.id, await file.toBuffer(), {
      allow: ['image', 'video'],
      maxImageBytes: ctx.config.maxImageBytes,
      maxVideoBytes: ctx.config.maxVideoBytes,
    });
    return reply.code(201).send(upload);
  });
}
