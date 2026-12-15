import type { AppNotification, FriendsState, RoomSummary } from '@chatit/shared';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useToast } from '../components/Toaster';
import { notificationLink, notificationText } from '../lib/notifications';
import { getSocket } from '../lib/socket';
import { meKey, useMe } from './auth';
import { keys } from './queries';

export type ConnectionStatus = 'offline' | 'connecting' | 'connected';

const StatusContext = createContext<ConnectionStatus>('offline');

export const useConnectionStatus = () => useContext(StatusContext);

/**
 * Owns the app's single socket connection while someone is signed in and keeps
 * the query cache in sync with server pushes (notifications, friends, room
 * head-counts). Room-specific events are handled by useRoomChat.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { data: me } = useMe();
  const userId = me?.id;
  const queryClient = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState<ConnectionStatus>('offline');

  useEffect(() => {
    if (!userId) return;
    const socket = getSocket();
    let hasConnected = false;

    const refreshAll = () => {
      void queryClient.invalidateQueries({ queryKey: keys.friends });
      void queryClient.invalidateQueries({ queryKey: keys.notifications });
      void queryClient.invalidateQueries({ queryKey: keys.rooms });
    };

    const onConnect = () => {
      setStatus('connected');
      // Catch up on anything pushed while the connection was down.
      if (hasConnected) refreshAll();
      hasConnected = true;
    };
    const onDisconnect = () => setStatus('connecting');
    const onConnectError = (error: Error) => {
      if (error.message === 'unauthorized') {
        // The session ended (expired, or signed out on another device).
        queryClient.setQueryData(meKey, null);
        return;
      }
      setStatus('connecting');
    };
    const onNotification = (notification: AppNotification) => {
      queryClient.setQueryData<AppNotification[]>(keys.notifications, (current) =>
        current ? [notification, ...current.filter((n) => n.id !== notification.id)] : current,
      );
      toast(notificationText(notification), { link: notificationLink(notification) });
      if (notification.type === 'room_invite') {
        void queryClient.invalidateQueries({ queryKey: keys.rooms });
        if (notification.room) void queryClient.invalidateQueries({ queryKey: keys.room(notification.room.id) });
      }
    };
    const onFriendsChanged = () => {
      void queryClient.invalidateQueries({ queryKey: keys.friends });
      void queryClient.invalidateQueries({ queryKey: keys.profiles });
    };
    const onFriendPresence = ({ userId: friendId, online }: { userId: string; online: boolean }) => {
      queryClient.setQueryData<FriendsState>(keys.friends, (current) =>
        current && { ...current, friends: current.friends.map((f) => (f.id === friendId ? { ...f, online } : f)) },
      );
    };
    const onModeration = ({ message }: { message: string }) => toast(message, { tone: 'error' });
    const onLobby = ({ roomId, online }: { roomId: string; online: number }) => {
      queryClient.setQueryData<RoomSummary[]>(keys.rooms, (rooms) =>
        rooms?.map((room) => (room.id === roomId ? { ...room, online } : room)),
      );
      queryClient.setQueryData<RoomSummary>(keys.room(roomId), (room) => room && { ...room, online });
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);
    socket.on('notification:new', onNotification);
    socket.on('friends:changed', onFriendsChanged);
    socket.on('friend:presence', onFriendPresence);
    socket.on('lobby:online', onLobby);
    socket.on('moderation:notice', onModeration);
    setStatus(socket.connected ? 'connected' : 'connecting');
    socket.connect();

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
      socket.off('notification:new', onNotification);
      socket.off('friends:changed', onFriendsChanged);
      socket.off('friend:presence', onFriendPresence);
      socket.off('lobby:online', onLobby);
      socket.off('moderation:notice', onModeration);
      socket.disconnect();
      setStatus('offline');
    };
  }, [userId, queryClient, toast]);

  return <StatusContext.Provider value={status}>{children}</StatusContext.Provider>;
}
