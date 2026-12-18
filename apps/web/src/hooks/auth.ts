import type { AuthProviders, GoogleSignupInput, LoginInput, Me, PendingGoogleSignup, RegisterInput } from '@chatit/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../lib/api';

export const meKey = ['me'] as const;

/** The signed-in user, or null when signed out. */
export function useMe() {
  return useQuery({
    queryKey: meKey,
    queryFn: async () => {
      try {
        return (await api<{ user: Me }>('/auth/me')).user;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: Infinity,
    retry: false,
  });
}

/** Clears cached data from the previous user and stores the new one. */
function useSetSession() {
  const queryClient = useQueryClient();
  return (user: Me | null) => {
    queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== meKey[0] });
    queryClient.setQueryData(meKey, user);
  };
}

export function useLogin() {
  const setSession = useSetSession();
  return useMutation({
    mutationFn: (input: LoginInput) => api<{ user: Me }>('/auth/login', { method: 'POST', json: input }),
    onSuccess: ({ user }) => setSession(user),
  });
}

export function useRegister() {
  const setSession = useSetSession();
  return useMutation({
    mutationFn: (input: RegisterInput) => api<{ user: Me }>('/auth/register', { method: 'POST', json: input }),
    onSuccess: ({ user }) => setSession(user),
  });
}

export function useLogout() {
  const setSession = useSetSession();
  return useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    onSettled: () => setSession(null),
  });
}

/** Sign-in methods the server offers besides a password. */
export function useAuthProviders() {
  return useQuery({
    queryKey: ['auth-providers'],
    queryFn: () => api<AuthProviders>('/auth/providers'),
    staleTime: Infinity,
    retry: false,
  });
}

/** The Google details of someone finishing a sign-up started with Google. */
export function usePendingGoogleSignup() {
  return useQuery({
    queryKey: ['google-signup'],
    queryFn: () => api<PendingGoogleSignup>('/auth/google/signup'),
    staleTime: Infinity,
    retry: false,
  });
}

export function useFinishGoogleSignup() {
  const setSession = useSetSession();
  return useMutation({
    mutationFn: (input: GoogleSignupInput) => api<{ user: Me; next: string }>('/auth/google/signup', { method: 'POST', json: input }),
    onSuccess: ({ user }) => setSession(user),
  });
}
