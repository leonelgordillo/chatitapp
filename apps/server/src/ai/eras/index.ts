import { twenties } from './1920s';
import { fifties } from './1950s';
import { sixties } from './1960s';
import { seventies } from './1970s';
import { eighties } from './1980s';
import { nineties } from './1990s';
import type { Era, Persona } from './types';

export type { Era, EraPhoto, EraVideo, Persona } from './types';

export const ERAS: readonly Era[] = [twenties, fifties, sixties, seventies, eighties, nineties];

const byId = new Map(ERAS.map((era) => [era.id, era]));

export function findEra(id: string | null | undefined): Era | undefined {
  return id ? byId.get(id) : undefined;
}

/** The stable key stored on a character's user row and in a room's cast, e.g. "1980s:roxy". */
export const personaKey = (era: Era, persona: Persona) => `${era.id}:${persona.id}`;
