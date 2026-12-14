/** JSON shapes returned by the API. Dates are ISO-8601 strings. */

export interface UserSummary {
  id: string;
  username: string;
  avatarUrl: string | null;
}

export interface Me extends UserSummary {
  email: string;
  allowInvites: boolean;
  showCreatedRooms: boolean;
  createdAt: string;
}

export type RoomKind = 'general' | 'youtube';

export interface RoomSummary {
  id: string;
  topic: string;
  kind: RoomKind;
  youtubeId: string | null;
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

export interface PublicProfile {
  user: UserSummary & { createdAt: string };
  /** Rooms this user created, or null when they hide them. */
  rooms: RoomSummary[] | null;
  isFriend: boolean;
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
