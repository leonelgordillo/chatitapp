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
}

export interface ChatMessage {
  id: number;
  roomId: string;
  kind: MessageKind;
  body: string;
  author: UserSummary | null;
  attachment: Attachment | null;
  youtubeId: string | null;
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
  era: { id: string; label: string; year: number };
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

export interface ApiErrorBody {
  error: string;
  details?: unknown;
}
