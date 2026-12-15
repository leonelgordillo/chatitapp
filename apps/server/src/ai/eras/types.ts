/**
 * An AI character. Characters are invented types of people from their decade,
 * never real people.
 */
export interface Persona {
  /** Unique within the era, e.g. "roxy". */
  id: string;
  name: string;
  /** The account name shown in chat. Must be a valid username. */
  username: string;
  age: number;
  /** One line for room member lists, e.g. "Record store clerk, 19". */
  tagline: string;
  /** Shown on the character's profile page. */
  bio: string;
  /** Personality, interests and voice. Only the model sees this. */
  prompt: string;
}

export interface Era {
  /** e.g. "1980s" */
  id: string;
  label: string;
  /** The year the room is set in. */
  year: number;
  /** One public sentence setting the scene. */
  blurb: string;
  /**
   * What someone living then would know: prices, technology, what hasn't
   * happened yet, the news, culture and slang. Keeps the characters in period.
   */
  reference: string;
  personas: Persona[];
}
