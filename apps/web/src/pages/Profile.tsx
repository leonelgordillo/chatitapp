import { changePasswordSchema, type Me, type PublicProfile } from '@chatit/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Camera,
  Check,
  GraduationCap,
  Hourglass,
  KeyRound,
  LoaderCircle,
  Lock,
  ShieldCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { RoomCard } from '../components/RoomCard';
import { useToast } from '../components/Toaster';
import { AiBadge, Avatar, Button, EmptyState, ErrorNotice, Field, Spinner } from '../components/ui';
import { meKey, useMe } from '../hooks/auth';
import { keys, useDocumentTitle, useFriendActions, useFriends, useProfile } from '../hooks/queries';
import { api, ApiError, errorMessage, uploadFile } from '../lib/api';
import { cn, formatMonthYear, issuesByField } from '../lib/format';

export function ProfilePage() {
  const { username = '' } = useParams();
  const { data: me } = useMe();
  const profile = useProfile(username);
  useDocumentTitle(profile.data?.user.username ?? username);

  if (profile.isPending) return <Spinner />;
  if (profile.isError) {
    if (profile.error instanceof ApiError && profile.error.status === 404) {
      return (
        <EmptyState title="User not found">
          There's nobody called {username}.{' '}
          <Link to="/rooms" className="text-violet-300 hover:text-violet-200">
            Back to rooms
          </Link>
        </EmptyState>
      );
    }
    return (
      <div className="p-6">
        <ErrorNotice>{errorMessage(profile.error)}</ErrorNotice>
      </div>
    );
  }

  const { user, rooms, character } = profile.data;
  const isSelf = user.id === me?.id;
  // Show my own avatar from the session so a new upload appears immediately.
  const shown = isSelf && me ? me : user;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-10 px-4 py-8">
      <div className="flex flex-wrap items-center gap-5">
        <Avatar user={shown} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="flex items-center gap-2 truncate text-2xl font-bold tracking-tight">
            {user.username}
            {user.isBot && <AiBadge className="text-xs" />}
          </h1>
          <p className="text-sm text-zinc-400">
            {character ? character.tagline : `Joined ${formatMonthYear(user.createdAt)}`}
          </p>
        </div>
        {!isSelf && !user.isBot && <FriendButton profile={profile.data} />}
      </div>

      {character && (
        <section className="rounded-2xl border border-ink-700 bg-ink-900/60 p-5">
          <p className="flex items-center gap-1.5 text-sm font-medium text-amber-300">
            {character.era ? (
              <>
                <Hourglass className="size-4" aria-hidden /> {character.era.label}, {character.era.year}
              </>
            ) : (
              <>
                <GraduationCap className="size-4" aria-hidden /> Lesson rooms, in the present day
              </>
            )}
          </p>
          <p className="mt-2 text-zinc-200">{character.bio}</p>
          <p className="mt-3 text-xs text-zinc-500">
            {character.era
              ? `${character.name} is an AI character played by Claude: an invented person of their time, not a real one.`
              : `The ${character.name} is played by Claude, and it can make mistakes: check what matters.`}
          </p>
        </section>
      )}

      <section>
        <h2 className="mb-4 text-lg font-semibold">
          {isSelf
            ? 'Your rooms'
            : character
              ? character.era
                ? `Rooms ${character.name} hangs out in`
                : 'Lesson rooms'
              : 'Rooms'}
        </h2>
        {rooms === null ? (
          <p className="flex items-center gap-2 text-sm text-zinc-400">
            <Lock className="size-4" aria-hidden /> {user.username} keeps their rooms private.
          </p>
        ) : rooms.length === 0 ? (
          <p className="text-sm text-zinc-400">{isSelf ? "You haven't started any rooms yet." : 'No rooms yet.'}</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {rooms.map((room) => (
              <RoomCard key={room.id} room={room} />
            ))}
          </div>
        )}
      </section>

      {isSelf && me && <Settings me={me} />}
    </div>
  );
}

function FriendButton({ profile }: { profile: PublicProfile }) {
  const friends = useFriends();
  const actions = useFriendActions();
  const toast = useToast();
  const { user } = profile;
  const incoming = friends.data?.incoming.find((request) => request.user.id === user.id);
  const outgoing = friends.data?.outgoing.find((request) => request.user.id === user.id);

  if (profile.isFriend) {
    return (
      <Button
        variant="secondary"
        onClick={() => {
          if (window.confirm(`Remove ${user.username} from your friends?`)) actions.remove.mutate(user.id);
        }}
      >
        <UserMinus className="size-4" aria-hidden /> Remove friend
      </Button>
    );
  }
  if (incoming) {
    return (
      <div className="flex gap-2">
        <Button onClick={() => actions.accept.mutate(incoming.id)} loading={actions.accept.isPending}>
          <Check className="size-4" aria-hidden /> Accept request
        </Button>
        <Button variant="ghost" onClick={() => actions.dismiss.mutate(incoming.id)}>
          Decline
        </Button>
      </div>
    );
  }
  if (outgoing) {
    return (
      <Button variant="secondary" onClick={() => actions.dismiss.mutate(outgoing.id)}>
        Cancel request
      </Button>
    );
  }
  return (
    <Button
      loading={actions.request.isPending}
      onClick={() =>
        actions.request.mutate(user.username, {
          onSuccess: ({ status }) =>
            toast(status === 'accepted' ? `You and ${user.username} are now friends` : 'Friend request sent'),
          onError: (error) => toast(errorMessage(error), { tone: 'error' }),
        })
      }
    >
      <UserPlus className="size-4" aria-hidden /> Add friend
    </Button>
  );
}

function SettingsCard({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-ink-700 bg-ink-900/60 p-5">
      <h3 className="mb-4 flex items-center gap-2 font-semibold">
        <span className="text-violet-300">{icon}</span>
        {title}
      </h3>
      {children}
    </div>
  );
}

function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange: (value: boolean) => void; label: string; description: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-2">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-zinc-400">{description}</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn('relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors', checked ? 'bg-violet-600' : 'bg-ink-600')}
      >
        <span
          className={cn('absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform', checked && 'translate-x-5')}
        />
      </button>
    </label>
  );
}

function Settings({ me }: { me: Me }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const avatarInput = useRef<HTMLInputElement>(null);
  const [avatarProgress, setAvatarProgress] = useState<number | null>(null);

  const onAvatar = async (file: File) => {
    setAvatarProgress(0);
    try {
      const { user } = await uploadFile<{ user: Me }>(file, { path: '/api/me/avatar', onProgress: setAvatarProgress });
      queryClient.setQueryData(meKey, user);
      void queryClient.invalidateQueries({ queryKey: keys.profiles });
      toast('Profile picture updated');
    } catch (error) {
      toast(errorMessage(error), { tone: 'error' });
    } finally {
      setAvatarProgress(null);
      if (avatarInput.current) avatarInput.current.value = '';
    }
  };

  const preferences = useMutation({
    mutationFn: (changes: Partial<Pick<Me, 'allowInvites' | 'showCreatedRooms'>>) =>
      api<{ user: Me }>('/me', { method: 'PATCH', json: changes }),
    onSuccess: ({ user }) => {
      queryClient.setQueryData(meKey, user);
      void queryClient.invalidateQueries({ queryKey: keys.profiles });
    },
    onError: (error) => toast(errorMessage(error), { tone: 'error' }),
  });

  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '' });
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string>>({});
  const changePassword = useMutation({
    mutationFn: (input: typeof passwords) => api<void>('/me/password', { method: 'POST', json: input }),
    onSuccess: () => {
      setPasswords({ currentPassword: '', newPassword: '' });
      toast('Password changed. Your other devices were signed out.');
    },
  });

  const onChangePassword = (event: FormEvent) => {
    event.preventDefault();
    const parsed = changePasswordSchema.safeParse(passwords);
    if (!parsed.success) return setPasswordErrors(issuesByField(parsed.error.issues));
    setPasswordErrors({});
    changePassword.mutate(parsed.data);
  };

  return (
    <section>
      <h2 className="mb-4 text-lg font-semibold">Settings</h2>
      <div className="grid gap-4 md:grid-cols-2">
        <SettingsCard icon={<Camera className="size-4" />} title="Profile picture">
          <div className="flex items-center gap-4">
            <Avatar user={me} size="lg" />
            <div className="flex flex-col gap-2">
              <input
                ref={avatarInput}
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void onAvatar(file);
                }}
              />
              <Button variant="secondary" size="sm" disabled={avatarProgress !== null} onClick={() => avatarInput.current?.click()}>
                {avatarProgress !== null ? (
                  <>
                    <LoaderCircle className="size-4 animate-spin" aria-hidden /> {avatarProgress}%
                  </>
                ) : (
                  'Upload a picture'
                )}
              </Button>
              <p className="text-xs text-zinc-500">PNG, JPEG, GIF or WebP, up to 2 MB.</p>
            </div>
          </div>
          <p className="mt-4 text-xs text-zinc-500">
            Signed in as <span className="text-zinc-300">{me.email}</span>. Your email is never shown to other people.
          </p>
        </SettingsCard>

        <SettingsCard icon={<ShieldCheck className="size-4" />} title="Privacy">
          <Toggle
            label="Allow room invites"
            description="Friends can invite you to rooms."
            checked={me.allowInvites}
            onChange={(allowInvites) => preferences.mutate({ allowInvites })}
          />
          <Toggle
            label="Show my rooms on my profile"
            description="Other people can see the rooms you started."
            checked={me.showCreatedRooms}
            onChange={(showCreatedRooms) => preferences.mutate({ showCreatedRooms })}
          />
        </SettingsCard>

        <SettingsCard icon={<KeyRound className="size-4" />} title="Change password">
          <form onSubmit={onChangePassword} noValidate className="flex flex-col gap-3">
            {changePassword.error && <ErrorNotice>{errorMessage(changePassword.error)}</ErrorNotice>}
            <Field
              label="Current password"
              type="password"
              autoComplete="current-password"
              value={passwords.currentPassword}
              onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })}
              error={passwordErrors.currentPassword}
            />
            <Field
              label="New password"
              type="password"
              autoComplete="new-password"
              value={passwords.newPassword}
              onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })}
              error={passwordErrors.newPassword}
              hint="At least 8 characters. Other devices will be signed out."
            />
            <Button type="submit" variant="secondary" loading={changePassword.isPending} className="self-start">
              Update password
            </Button>
          </form>
        </SettingsCard>
      </div>
    </section>
  );
}
