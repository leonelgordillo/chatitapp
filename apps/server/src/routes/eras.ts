import type { ErasResponse } from '@chatit/shared';
import type { FastifyInstance } from 'fastify';
import { ERAS, personaKey } from '../ai/eras';
import { requireUser } from '../auth/hooks';
import type { AppContext } from '../context';

export function eraRoutes(app: FastifyInstance, ctx: AppContext) {
  /** The decades and characters an era room can be created with. */
  app.get('/api/eras', async (request): Promise<ErasResponse> => {
    requireUser(request);
    return {
      enabled: ctx.ai.enabled,
      eras: ERAS.map((era) => ({
        id: era.id,
        label: era.label,
        year: era.year,
        blurb: era.blurb,
        characters: era.personas.flatMap((persona) => {
          const bot = ctx.ai.bots.get(personaKey(era, persona));
          return bot ? [{ id: persona.id, name: persona.name, username: bot.user.username, tagline: persona.tagline }] : [];
        }),
      })),
    };
  });
}
