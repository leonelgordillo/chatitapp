import type { BotCharacter, CharacterProfile, RoomEra } from '@chatit/shared';
import { eq, isNotNull } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { SessionUser } from '../auth/sessions';
import type { Db } from '../db/client';
import { users, type UserRow } from '../db/schema';
import { toUserSummary } from '../lib/dto';
import { ERAS, findEra, personaKey, type Era, type Persona } from './eras';

/** Not an Argon2 hash, so no password ever verifies against it. Login also refuses characters outright. */
const NO_PASSWORD = '!ai-character';

export interface Bot {
  /** e.g. "1980s:roxy" */
  key: string;
  era: Era;
  persona: Persona;
  user: SessionUser;
}

/** The AI characters' accounts, loaded once at startup. */
export class BotRegistry {
  private readonly byKey = new Map<string, Bot>();
  private readonly byUserId = new Map<string, Bot>();

  constructor(bots: Bot[]) {
    for (const bot of bots) {
      this.byKey.set(bot.key, bot);
      this.byUserId.set(bot.user.id, bot);
    }
  }

  get(key: string): Bot | undefined {
    return this.byKey.get(key);
  }

  byId(userId: string): Bot | undefined {
    return this.byUserId.get(userId);
  }
}

export function toBotCharacter(bot: Bot): BotCharacter {
  return { ...toUserSummary(bot.user), name: bot.persona.name, tagline: bot.persona.tagline };
}

export function toRoomEra(bots: BotRegistry, eraId: string, castKeys: readonly string[]): RoomEra | null {
  const era = findEra(eraId);
  if (!era) return null;
  const cast = castKeys.flatMap((key) => {
    const bot = bots.get(key);
    return bot ? [toBotCharacter(bot)] : [];
  });
  return { id: era.id, label: era.label, year: era.year, cast };
}

export function toCharacterProfile(bot: Bot): CharacterProfile {
  return {
    name: bot.persona.name,
    tagline: bot.persona.tagline,
    bio: bot.persona.bio,
    era: { id: bot.era.id, label: bot.era.label, year: bot.era.year },
  };
}

const withoutPassword = ({ passwordHash: _omit, ...user }: UserRow): SessionUser => user;

/**
 * Makes sure every character has a user account, creating the missing ones.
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
  return new BotRegistry(bots);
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
