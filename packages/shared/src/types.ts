/** JSON shapes returned by the API. Dates are ISO-8601 strings. */

export interface UserSummary {
  id: string;
  username: string;
  avatarUrl: string | null;
  /** True for the AI characters who live in era rooms. */
  isBot: boolean;
}

export interface Me extends UserSummary {
  email: string;
  allowInvites: boolean;
  showCreatedRooms: boolean;
  /** False for accounts that only sign in with Google. */
  hasPassword: boolean;
  /** Whether a Google account is connected for signing in. */
  googleConnected: boolean;
  createdAt: string;
}

export type RoomKind = 'general' | 'youtube' | 'era';

/** An AI character as shown in a room or profile. */
export interface BotCharacter extends UserSummary {
  /** First name the character goes by, e.g. "Roxy". */
  name: string;
  /** One line about them, e.g. "Record store clerk, 19". */
  tagline: string;
}

/** The decade an era room is set in, and the AI characters who live there. */
export interface RoomEra {
  id: string;
  label: string;
  /** The year the room is set in, e.g. 1985. */
  year: number;
  cast: BotCharacter[];
  /** Set for lesson rooms. */
  lesson: RoomLesson | null;
}

/** A topic a lesson room's round can be about. */
export interface LessonTopicOption {
  id: string;
  title: string;
}

/** A guided round under way: the characters talk a topic over, then the guide wraps up. */
export interface LessonRound {
  /** Null for a topic someone typed in. */
  topicId: string | null;
  title: string;
  startedBy: UserSummary;
  /** Character messages so far, out of `turns`. */
  turn: number;
  turns: number;
}

/**
 * Lesson rooms: the characters talk through the events of their time in guided
 * rounds, and a present-day guide explains what happened next.
 */
export interface RoomLesson {
  guide: BotCharacter;
  topics: LessonTopicOption[];
  round: LessonRound | null;
}

/** A character that can be cast in a new era room. */
export interface EraCharacterOption {
  /** Pass this in createRoom's `cast`. */
  id: string;
  name: string;
  username: string;
  tagline: string;
}

export interface EraSummary {
  id: string;
  label: string;
  year: number;
  /** A sentence setting the scene. */
  blurb: string;
  characters: EraCharacterOption[];
}

export interface ErasResponse {
  /** False when this server has no Claude credentials, so era rooms can't be created. */
  enabled: boolean;
  eras: EraSummary[];
}

export interface RoomSummary {
  id: string;
  topic: string;
  kind: RoomKind;
  youtubeId: string | null;
  /** Set for era rooms. */
  era: RoomEra | null;
  isPrivate: boolean;
  owner: UserSummary;
  createdAt: string;
  /** Number of distinct users currently in the room. */
  online: number;
  /** Whether the current user can read and post (public room, owner, or member). */
  hasAccess: boolean;
}

export type MessageKind = 'text' | 'image' | 'video' | 'youtube';

export interface Attachment {
  url: string;
  mime: string;
  /** Description of the image, when known (set for photos AI characters share). */
  alt?: string;
  /** Who took the photo and its license, when it needs saying. */
  credit?: string;
}

/** Who removed a message, and why. */
export interface MessageRemoval {
  by: 'author' | 'owner' | 'moderation';
  /** Set for moderation removals, e.g. "Insulting another member". */
  reason: string | null;
}

export interface ChatMessage {
  id: number;
  roomId: string;
  kind: MessageKind;
  body: string;
  author: UserSummary | null;
  attachment: Attachment | null;
  youtubeId: string | null;
  /** Set when the message was removed; its body and attachment are then empty. */
  removed: MessageRemoval | null;
  createdAt: string;
}

export interface MessagePage {
  messages: ChatMessage[];
  hasMore: boolean;
}

export interface Friend extends UserSummary {
  online: boolean;
}

export interface FriendRequest {
  id: string;
  user: UserSummary;
  createdAt: string;
}

export interface FriendsState {
  friends: Friend[];
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
}

export type NotificationType = 'friend_request' | 'friend_accepted' | 'room_invite';

export interface AppNotification {
  id: string;
  type: NotificationType;
  actor: UserSummary | null;
  room: { id: string; topic: string } | null;
  read: boolean;
  createdAt: string;
}

export interface CharacterProfile {
  name: string;
  tagline: string;
  bio: string;
  /** Null for the present-day guide, who belongs to no era. */
  era: { id: string; label: string; year: number } | null;
}

export interface PublicProfile {
  user: UserSummary & { createdAt: string };
  /** Rooms this user created (for an AI character, the rooms they appear in), or null when hidden. */
  rooms: RoomSummary[] | null;
  isFriend: boolean;
  /** Set when the user is an AI character. */
  character: CharacterProfile | null;
}

export interface Upload {
  id: string;
  url: string;
  mime: string;
  kind: 'image' | 'video';
}

/** A video waiting its turn in a watch party. */
export interface WatchVideo {
  key: string;
  videoId: string;
  title: string | null;
  addedBy: UserSummary;
}

/**
 * A room's watch party: everyone's player follows this. `position` is where
 * the video was at `serverTime` (server clock, ms since epoch); while playing,
 * the current position is position + (now - serverTime) / 1000.
 */
export interface WatchState {
  roomId: string;
  videoId: string | null;
  title: string | null;
  playing: boolean;
  position: number;
  serverTime: number;
  /** Who can play, pause, seek and change the video: the room owner, or everyone. Anyone can while the owner is away. */
  control: 'owner' | 'everyone';
  queue: WatchVideo[];
  /** The last change, for "alice paused" notes. */
  lastAction: { by: UserSummary; action: WatchControl['action'] } | null;
}

export type WatchControl =
  | { action: 'play'; position: number }
  | { action: 'pause'; position: number }
  | { action: 'seek'; position: number }
  | { action: 'load'; url: string }
  | { action: 'queue'; url: string }
  | { action: 'dequeue'; key: string }
  | { action: 'next' }
  /** Sent by every player when the video finishes; only the first one counts. */
  | { action: 'ended'; videoId: string }
  | { action: 'setControl'; control: 'owner' | 'everyone' }
  | { action: 'stop' };

export interface ApiErrorBody {
  error: string;
  details?: unknown;
}

/** Sign-in methods the server offers besides username and password. */
export interface AuthProviders {
  google: boolean;
}

/** A Google sign-up waiting for a username and the age check. */
export interface PendingGoogleSignup {
  email: string;
  /** A username to start from, made from the Google account's name; may already be taken. */
  suggestedUsername: string;
}
