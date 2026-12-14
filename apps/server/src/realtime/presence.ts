import type { UserSummary } from '@chatit/shared';

interface RoomEntry {
  user: UserSummary;
  sockets: Set<string>;
}

/**
 * Tracks who is online and who is in which room, per socket, so a user with
 * two tabs open counts once and only "leaves" when their last tab does.
 *
 * In-memory is correct for a single server process. To run several, move this
 * into Redis (sets per room/user) alongside the Socket.io Redis adapter. The
 * 2019 version stored JSON blobs in Redis with read-modify-write races and
 * wiped the whole Redis server (FLUSHALL) on every boot.
 */
export class Presence {
  private readonly userSockets = new Map<string, Set<string>>();
  private readonly rooms = new Map<string, Map<string, RoomEntry>>();

  /** Returns true when this is the user's first open connection. */
  connect(userId: string, socketId: string): boolean {
    let sockets = this.userSockets.get(userId);
    if (!sockets) {
      sockets = new Set();
      this.userSockets.set(userId, sockets);
    }
    sockets.add(socketId);
    return sockets.size === 1;
  }

  /** Returns true when the user has no connections left. */
  disconnect(userId: string, socketId: string): boolean {
    const sockets = this.userSockets.get(userId);
    if (!sockets?.delete(socketId)) return false;
    if (sockets.size > 0) return false;
    this.userSockets.delete(userId);
    return true;
  }

  isOnline(userId: string): boolean {
    return this.userSockets.has(userId);
  }

  /** Returns true when the user wasn't already in the room from another socket. */
  joinRoom(roomId: string, user: UserSummary, socketId: string): boolean {
    let members = this.rooms.get(roomId);
    if (!members) {
      members = new Map();
      this.rooms.set(roomId, members);
    }
    let entry = members.get(user.id);
    if (!entry) {
      entry = { user, sockets: new Set() };
      members.set(user.id, entry);
    }
    const isNew = entry.sockets.size === 0;
    entry.sockets.add(socketId);
    return isNew;
  }

  /** Returns the user when their last socket left the room, otherwise null. */
  leaveRoom(roomId: string, userId: string, socketId: string): UserSummary | null {
    const members = this.rooms.get(roomId);
    const entry = members?.get(userId);
    if (!members || !entry?.sockets.delete(socketId) || entry.sockets.size > 0) return null;
    members.delete(userId);
    if (members.size === 0) this.rooms.delete(roomId);
    return entry.user;
  }

  roomUsers(roomId: string): UserSummary[] {
    const members = this.rooms.get(roomId);
    if (!members) return [];
    return [...members.values()].map((entry) => entry.user).sort((a, b) => a.username.localeCompare(b.username));
  }

  roomCount(roomId: string): number {
    return this.rooms.get(roomId)?.size ?? 0;
  }
}
