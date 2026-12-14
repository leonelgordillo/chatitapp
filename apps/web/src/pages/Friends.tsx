import { usernameSchema, type FriendRequest } from '@chatit/shared';
import { Check, UserMinus, UserPlus, Users, X } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useToast } from '../components/Toaster';
import { Avatar, Button, EmptyState, ErrorNotice, IconButton, Spinner } from '../components/ui';
import { useDocumentTitle, useFriendActions, useFriends } from '../hooks/queries';
import { errorMessage } from '../lib/api';
import { timeAgo } from '../lib/format';

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-ink-700 bg-ink-900/60">
      <h2 className="border-b border-ink-700 px-4 py-3 text-sm font-semibold">
        {title}
        {count !== undefined && <span className="ml-2 text-zinc-500">{count}</span>}
      </h2>
      {children}
    </section>
  );
}

function RequestRow({ request, actions }: { request: FriendRequest; actions: ReactNode }) {
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <Link to={`/u/${request.user.username}`} className="flex min-w-0 flex-1 items-center gap-3">
        <Avatar user={request.user} size="md" />
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium hover:underline">{request.user.username}</span>
          <span className="block text-xs text-zinc-500">{timeAgo(request.createdAt)}</span>
        </span>
      </Link>
      <div className="flex shrink-0 gap-2">{actions}</div>
    </li>
  );
}

export function FriendsPage() {
  useDocumentTitle('Friends');
  const friends = useFriends();
  const actions = useFriendActions();
  const toast = useToast();
  const [username, setUsername] = useState('');
  const [error, setError] = useState<string | null>(null);

  const onAdd = (event: FormEvent) => {
    event.preventDefault();
    const parsed = usernameSchema.safeParse(username);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Enter a username');
    setError(null);
    actions.request.mutate(parsed.data, {
      onSuccess: ({ status }) => {
        setUsername('');
        toast(status === 'accepted' ? `You and ${parsed.data} are now friends` : `Friend request sent to ${parsed.data}`);
      },
      onError: (cause) => setError(errorMessage(cause)),
    });
  };

  const sortedFriends = [...(friends.data?.friends ?? [])].sort(
    (a, b) => Number(b.online) - Number(a.online) || a.username.localeCompare(b.username),
  );

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Friends</h1>
        <p className="mt-1 text-sm text-zinc-400">Friends can see when you're online and invite you to private rooms.</p>
      </div>

      <form onSubmit={onAdd} noValidate className="flex flex-col gap-2">
        <label htmlFor="add-friend" className="text-sm font-medium text-zinc-300">
          Add a friend by username
        </label>
        <div className="flex gap-2">
          <input
            id="add-friend"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="username"
            autoComplete="off"
            className="min-w-0 flex-1 rounded-lg border border-ink-600 bg-ink-900 px-3 py-2 text-sm placeholder:text-zinc-500 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/30 focus:outline-none"
          />
          <Button type="submit" loading={actions.request.isPending}>
            <UserPlus className="size-4" aria-hidden /> Send request
          </Button>
        </div>
        {error && <ErrorNotice>{error}</ErrorNotice>}
      </form>

      {friends.isPending ? (
        <Spinner />
      ) : friends.isError ? (
        <ErrorNotice>{errorMessage(friends.error)}</ErrorNotice>
      ) : (
        <>
          {friends.data.incoming.length > 0 && (
            <Section title="Requests" count={friends.data.incoming.length}>
              <ul className="divide-y divide-ink-700">
                {friends.data.incoming.map((request) => (
                  <RequestRow
                    key={request.id}
                    request={request}
                    actions={
                      <>
                        <Button size="sm" onClick={() => actions.accept.mutate(request.id)}>
                          <Check className="size-4" aria-hidden /> Accept
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => actions.dismiss.mutate(request.id)}>
                          Decline
                        </Button>
                      </>
                    }
                  />
                ))}
              </ul>
            </Section>
          )}

          <Section title="Your friends" count={sortedFriends.length}>
            {sortedFriends.length === 0 ? (
              <EmptyState icon={<Users className="size-8" />} title="No friends yet">
                Add people by username, or from their profile.
              </EmptyState>
            ) : (
              <ul className="divide-y divide-ink-700">
                {sortedFriends.map((friend) => (
                  <li key={friend.id} className="flex items-center gap-3 px-4 py-3">
                    <Link to={`/u/${friend.username}`} className="flex min-w-0 flex-1 items-center gap-3">
                      <span className="relative">
                        <Avatar user={friend} size="md" />
                        {friend.online && (
                          <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-ink-900 bg-emerald-400" aria-hidden />
                        )}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium hover:underline">{friend.username}</span>
                        <span className={friend.online ? 'text-xs text-emerald-400' : 'text-xs text-zinc-500'}>
                          {friend.online ? 'Online' : 'Offline'}
                        </span>
                      </span>
                    </Link>
                    <IconButton
                      label={`Remove ${friend.username}`}
                      onClick={() => {
                        if (window.confirm(`Remove ${friend.username} from your friends?`)) actions.remove.mutate(friend.id);
                      }}
                    >
                      <UserMinus className="size-4" />
                    </IconButton>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {friends.data.outgoing.length > 0 && (
            <Section title="Sent requests" count={friends.data.outgoing.length}>
              <ul className="divide-y divide-ink-700">
                {friends.data.outgoing.map((request) => (
                  <RequestRow
                    key={request.id}
                    request={request}
                    actions={
                      <Button size="sm" variant="ghost" onClick={() => actions.dismiss.mutate(request.id)}>
                        <X className="size-4" aria-hidden /> Cancel
                      </Button>
                    }
                  />
                ))}
              </ul>
            </Section>
          )}
        </>
      )}
    </div>
  );
}
