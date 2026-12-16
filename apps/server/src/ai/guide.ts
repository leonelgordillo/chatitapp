import type { Bot } from './bots';
import type { Era, Persona } from './eras';

/** The key on the guide's user row. Characters' keys look like "1980s:roxy". */
export const GUIDE_KEY = 'guide';

/**
 * The present-day guide in lesson rooms. It isn't one of an era's characters:
 * it's the one voice in the room that knows what happened next, and the
 * characters never hear it.
 */
export const GUIDE: Persona = {
  id: 'guide',
  name: 'Guide',
  username: 'Guide',
  age: 0,
  tagline: 'Present-day history guide',
  bio: 'The Guide is an AI history guide from the present day. In lesson rooms it opens each round, explains what happened next, and answers questions about the history behind the conversation.',
  prompt: '',
};

/** Character messages in a guided round, before the guide's wrap-up. */
export const ROUND_TURNS = 12;

/** "Bernice", "Bernice and Dottie", "Bernice, Dottie and Harold" */
export function namesList(cast: readonly Bot[]): string {
  const names = cast.map((bot) => bot.persona.name);
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** Posted by the guide when a lesson room is created. */
export function welcomeText(era: Era, cast: readonly Bot[], guide: Bot): string {
  const live = cast.length === 1 ? 'lives' : 'live';
  return `Welcome to a lesson room set in ${era.when}. ${namesList(cast)} ${live} then, so they only know their own time; I'm the guide from the present day. Pick a topic to start a round: they'll talk it over, then I'll tell you what happened next. Ask them, or me (@${guide.user.username}), anything along the way.`;
}

/** Posted by the guide as a round starts. `pickedBy` is set for a topic someone typed in. */
export function roundIntroText(title: string, cast: readonly Bot[], pickedBy?: string): string {
  const topic = pickedBy ? `"${title}", picked by ${pickedBy}` : title;
  return `Round: ${topic}. ${namesList(cast)} will talk it over. Listen in, and ask them anything along the way; I'll be back at the end with what happened next.`;
}

/** The guide's note when Claude can't be reached twice in a row during a round. */
export const CONNECTION_LOST_TEXT =
  "We'll have to stop the round here: I've lost touch with the characters for the moment. Try starting it again in a few minutes.";

/** Posted by the guide when a round stops because the AI spending limit was reached. */
export const OUT_OF_BUDGET_TEXT =
  "We'll have to stop the round here: the characters have used up today's talking time. Come back tomorrow for more.";
