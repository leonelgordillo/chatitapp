import type { AppNotification, ErasResponse, FriendsState, PublicProfile, RoomSummary } from '@chatit/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useToast } from '../components/Toaster';
import { api, errorMessage } from '../lib/api';

export const keys = {
  rooms: ['rooms'] as const,
  room: (id: string) => ['room', id] as const,
  friends: ['friends'] as const,
  notifications: ['notifications'] as const,
  profiles: ['profile'] as const,
  profile: (username: string) => ['profile', username.toLowerCase()] as const,
  eras: ['eras'] as const,
};

/** The decades and characters era rooms can be created with. They only change on deploy. */
export function useEras() {
  return useQuery({
    queryKey: keys.eras,
    queryFn: () => api<ErasResponse>('/eras'),
    staleTime: Infinity,
  });
}

export function useRooms() {
  return useQuery({
    queryKey: keys.rooms,
    queryFn: async () => (await api<{ rooms: RoomSummary[] }>('/rooms')).rooms,
  });
}

export function useRoom(id: string) {
  return useQuery({
    queryKey: keys.room(id),
    queryFn: async () => (await api<{ room: RoomSummary }>(`/rooms/${encodeURIComponent(id)}`)).room,
  });
}

export function useFriends() {
  return useQuery({ queryKey: keys.friends, queryFn: () => api<FriendsState>('/friends') });
}

export function useNotifications() {
  return useQuery({
    queryKey: keys.notifications,
    queryFn: async () => (await api<{ notifications: AppNotification[] }>('/notifications')).notifications,
  });
}

export function useProfile(username: string) {
  return useQuery({
    queryKey: keys.profile(username),
    queryFn: () => api<PublicProfile>(`/users/${encodeURIComponent(username)}`),
  });
}

/** Friend request actions. Errors surface as toasts unless the caller handles them. */
export function useFriendActions() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: keys.friends });
    void queryClient.invalidateQueries({ queryKey: keys.profiles });
  };
  const onError = (error: unknown) => toast(errorMessage(error), { tone: 'error' });

  return {
    request: useMutation({
      mutationFn: (username: string) =>
        api<{ status: 'requested' | 'accepted' }>('/friends/requests', { method: 'POST', json: { username } }),
      onSuccess: refresh,
    }),
    accept: useMutation({
      mutationFn: (requestId: string) => api<void>(`/friends/requests/${requestId}/accept`, { method: 'POST' }),
      onSuccess: refresh,
      onError,
    }),
    dismiss: useMutation({
      mutationFn: (requestId: string) => api<void>(`/friends/requests/${requestId}`, { method: 'DELETE' }),
      onSuccess: refresh,
      onError,
    }),
    remove: useMutation({
      mutationFn: (friendId: string) => api<void>(`/friends/${friendId}`, { method: 'DELETE' }),
      onSuccess: refresh,
      onError,
    }),
  };
}

export function useDocumentTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · Chat It` : 'Chat It';
  }, [title]);
}
