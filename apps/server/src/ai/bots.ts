import type { BotCharacter, CharacterProfile, LessonRound, RoomEra } from '@chatit/shared';
import { eq, isNotNull } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { toSessionUser, type SessionUser } from '../auth/sessions';
import type { Db } from '../db/client';
import { users, type UserRow } from '../db/schema';
import { toUserSummary } from '../lib/dto';
import { ERAS, findEra, personaKey, type Era, type Persona } from './eras';
import { ERA_TOPICS } from './eras/topics';
import { GUIDE, GUIDE_KEY } from './guide';

/** Not an Argon2 hash, so no password ever verifies against it. Login also refuses characters outright. */
const NO_PASSWORD = '!ai-character';

export interface Bot {
  /** e.g. "1980s:roxy" */
  key: string;
  era: Era;
  persona: Persona;
  user: SessionUser;
}

/** The AI characters' accounts, and the lesson rooms' guide, loaded once at startup. */
export class BotRegistry {
  private readonly byKey = new Map<string, Bot>();
  private readonly byUserId = new Map<string, Bot>();

  constructor(
    bots: Bot[],
    /** The present-day guide's account, or null if it couldn't be created. */
    readonly guideUser: SessionUser | null = null,
  ) {
    for (const bot of bots) {
      this.byKey.set(bot.key, bot);
      this.byUserId.set(bot.user.id, bot);
    }
  }

  /** A character, by key. */
  get(key: string): Bot | undefined {
    return this.byKey.get(key);
  }

  byId(userId: string): Bot | undefined {
    return this.byUserId.get(userId);
  }

  /** The guide, in a lesson room of this era. */
  guide(era: Era): Bot | null {
    return this.guideUser ? { key: GUIDE_KEY, era, persona: GUIDE, user: this.guideUser } : null;
  }
}

export function toBotCharacter(bot: Bot): BotCharacter {
  return { ...toUserSummary(bot.user), name: bot.persona.name, tagline: bot.persona.tagline };
}

export function toRoomEra(
  bots: BotRegistry,
  eraId: string,
  castKeys: readonly string[],
  lesson: { round: LessonRound | null } | null = null,
): RoomEra | null {
  const era = findEra(eraId);
  if (!era) return null;
  const cast = castKeys.flatMap((key) => {
    const bot = bots.get(key);
    return bot ? [toBotCharacter(bot)] : [];
  });
  const guide = lesson && bots.guide(era);
  return {
    id: era.id,
    label: era.label,
    year: era.year,
    cast,
    lesson: guide
      ? {
          guide: toBotCharacter(guide),
          topics: (ERA_TOPICS[era.id] ?? []).map(({ id, title }) => ({ id, title })),
          round: lesson.round,
        }
      : null,
  };
}

export function toCharacterProfile(bot: Bot): CharacterProfile {
  return {
    name: bot.persona.name,
    tagline: bot.persona.tagline,
    bio: bot.persona.bio,
    era: bot.key === GUIDE_KEY ? null : { id: bot.era.id, label: bot.era.label, year: bot.era.year },
  };
}

/** The guide's profile: it belongs to no era. */
export function guideProfile(): CharacterProfile {
  return { name: GUIDE.name, tagline: GUIDE.tagline, bio: GUIDE.bio, era: null };
}

const withoutPassword = (user: UserRow): SessionUser => toSessionUser(user);

/**
 * Makes sure every character, and the guide, has a user account, creating the missing ones.
 * Safe to run on every start, and from several processes at once.
 */
export async function seedBots(db: Db, log?: FastifyBaseLogger): Promise<BotRegistry> {
  const existing = await db.select().from(users).where(isNotNull(users.botKey));
  const rowsByKey = new Map(existing.map((row) => [row.botKey, row]));

  const bots: Bot[] = [];
  for (const era of ERAS) {
    for (const persona of era.personas) {
      const key = personaKey(era, persona);
      const row = rowsByKey.get(key) ?? (await createBotUser(db, key, persona));
      if (!row) {
        log?.error({ key }, 'could not create an account for an AI character');
        continue;
      }
      bots.push({ key, era, persona, user: withoutPassword(row) });
    }
  }
  const guide = rowsByKey.get(GUIDE_KEY) ?? (await createBotUser(db, GUIDE_KEY, GUIDE));
  if (!guide) log?.error('could not create an account for the lesson rooms\' guide');
  return new BotRegistry(bots, guide ? withoutPassword(guide) : null);
}

async function createBotUser(db: Db, key: string, persona: Persona): Promise<UserRow | null> {
  // If someone already registered the character's name, fall back to Roxy_85_ai, Roxy_85_ai2, ...
  for (let attempt = 0; attempt < 5; attempt++) {
    const suffix = attempt === 0 ? '' : attempt === 1 ? '_ai' : `_ai${attempt}`;
    const [row] = await db
      .insert(users)
      .values({
        username: `${persona.username}${suffix}`,
        // .invalid is reserved (RFC 2606), so this can never be a real person's address.
        email: `${key.replace(':', '.')}${suffix}@characters.invalid`,
        passwordHash: NO_PASSWORD,
        botKey: key,
        allowInvites: false,
        showCreatedRooms: false,
      })
      .onConflictDoNothing()
      .returning();
    if (row) return row;
    // Another server process may have just created it.
    const [created] = await db.select().from(users).where(eq(users.botKey, key)).limit(1);
    if (created) return created;
  }
  return null;
}
