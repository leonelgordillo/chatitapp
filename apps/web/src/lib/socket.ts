import type { ClientToServerEvents, ServerToClientEvents } from '@chatit/shared';
import { io, type Socket } from 'socket.io-client';

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socket: AppSocket | undefined;

/**
 * One shared connection for the whole app. It authenticates with the session
 * cookie and reconnects on its own. The 2019 client opened a new socket every
 * 15 seconds while disconnected and re-registered every listener each time,
 * which duplicated messages.
 */
export function getSocket(): AppSocket {
  socket ??= io({ autoConnect: false, withCredentials: true, transports: ['websocket', 'polling'] });
  return socket;
}
