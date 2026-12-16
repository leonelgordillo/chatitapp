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
  /** When exactly, for the guide's messages, e.g. "July 1956". */
  when: string;
  /** One public sentence setting the scene. */
  blurb: string;
  /**
   * What someone living then would know: prices, technology, what hasn't
   * happened yet, the news, culture and slang. Keeps the characters in period.
   */
  reference: string;
  personas: Persona[];
}

/** A public-domain photo an era's characters can share, stored in assets/era-photos/<era>/<id>.jpg. */
export interface EraPhoto {
  /** Unique within the era; the model shares it with [photo:<id>]. */
  id: string;
  /** What it shows, as someone then would describe it. The model reads it, and it's the image's alt text. */
  caption: string;
  /** Shown under the photo. */
  credit: string;
}

/**
 * A YouTube video an era's characters can share: newsreels, TV clips, records,
 * trailers and home movies whose content is from no later than the era's date
 * (when it was uploaded doesn't matter). It's posted as a YouTube message, so
 * the room can watch it together.
 */
export interface EraVideo {
  /** Unique within the era; the model shares it with [video:<id>]. */
  id: string;
  /** The 11-character YouTube video id. */
  youtubeId: string;
  /** What it is, as someone then would describe it. The model reads it. */
  caption: string;
  /** The YouTube channel that posted it, for checking it's still up. */
  channel: string;
}

/**
 * A topic for a guided round in a lesson room. The characters read `then`, so
 * it only says what people knew at the era's date; only the present-day guide
 * reads `next`.
 */
export interface LessonTopic {
  /** Unique within the era. */
  id: string;
  /** Short, for the topic picker, e.g. "The bus boycott". */
  title: string;
  /** What people living then know and argue about. */
  then: string;
  /** What happened next and why it mattered, for the guide's wrap-up. */
  next: string;
}
