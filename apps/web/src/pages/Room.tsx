import type { BotCharacter, ChatMessage, Friend, Me, RoomSummary, UserSummary } from '@chatit/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Crown, Hourglass, Lock, MessagesSquare, Tv, UserPlus, Users, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { Composer } from '../components/Composer';
import { LessonBar } from '../components/LessonBar';
import { MessageList } from '../components/MessageList';
import { useToast } from '../components/Toaster';
import { canControlWatch, WatchParty } from '../components/WatchParty';
import { AiBadge, Avatar, Button, EmptyState, ErrorNotice, Field, GuideBadge, IconButton, Modal, Spinner } from '../components/ui';
import { useMe } from '../hooks/auth';
import { keys, useDocumentTitle, useFriends, useRoom } from '../hooks/queries';
import { useLessonRound } from '../hooks/useLessonRound';
import { useRoomChat, type TypingUser } from '../hooks/useRoomChat';
import { useWatchParty } from '../hooks/useWatchParty';
import { api, ApiError, errorMessage } from '../lib/api';
import { cn } from '../lib/format';

/** Keyed by room id, so switching rooms mounts a fresh room (the 2019 app reused it and leaked listeners). */
export function RoomPage() {
  const { roomId = '' } = useParams();
  return <RoomScreen key={roomId} roomId={roomId} />;
}

function RoomScreen({ roomId }: { roomId: string }) {
  const room = useRoom(roomId);
  const { data: me } = useMe();
  useDocumentTitle(room.data?.topic ?? 'Room');

  if (room.isPending) return <Spinner className="h-full" />;
  if (room.isError) {
    if (room.error instanceof ApiError && room.error.status === 404) {
      return (
        <EmptyState icon={<MessagesSquare className="size-10" />} title="Room not found">
          It may have been removed, or the link is wrong.{' '}
          <Link to="/rooms" className="text-violet-300 hover:text-violet-200">
            Browse rooms
          </Link>
        </EmptyState>
      );
    }
    return (
      <div className="p-6">
        <ErrorNotice>{errorMessage(room.error)}</ErrorNotice>
      </div>
    );
  }
  if (!me) return null;
  if (!room.data.hasAccess) return <PasswordGate room={room.data} />;
  return <ChatRoom room={room.data} me={me} />;
}

function PasswordGate({ room }: { room: RoomSummary }) {
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');
  const join = useMutation({
    mutationFn: () => api<{ room: RoomSummary }>(`/rooms/${room.id}/join`, { method: 'POST', json: { password } }),
    onSuccess: ({ room: joined }) => {
      queryClient.setQueryData(keys.room(room.id), joined);
      void queryClient.invalidateQueries({ queryKey: keys.rooms });
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (password) join.mutate();
  };

  return (
    <div className="flex h-full items-center justify-center p-4">
      <form onSubmit={onSubmit} className="flex w-full max-w-sm flex-col gap-4 rounded-2xl border border-ink-700 bg-ink-900 p-6">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-violet-500/15 text-violet-300">
          <Lock className="size-5" aria-hidden />
        </div>
        <div className="text-center">
          <h1 className="text-lg font-semibold">{room.topic}</h1>
          <p className="mt-1 text-sm text-zinc-400">
            This room is private. Enter its password, or ask {room.owner.username} for an invite.
          </p>
        </div>
        {join.error && <ErrorNotice>{errorMessage(join.error)}</ErrorNotice>}
        <Field
          label="Room password"
          type="password"
          autoFocus
          autoComplete="off"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Button type="submit" loading={join.isPending} disabled={!password}>
          Join room
        </Button>
        <Link to="/rooms" className="text-center text-sm text-zinc-400 hover:text-zinc-200">
          Back to rooms
        </Link>
      </form>
    </div>
  );
}

function ChatRoom({ room, me }: { room: RoomSummary; me: Me }) {
  const chat = useRoomChat(room.id, me.id);
  const [membersOpen, setMembersOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [reporting, setReporting] = useState<ChatMessage | null>(null);
  // Watch parties: open from the start in YouTube rooms; elsewhere they open when someone starts one.
  const party = useWatchParty(room.id, chat.joinCount, true);
  const [watchRequested, setWatchRequested] = useState(room.kind === 'youtube');
  const [watchHidden, setWatchHidden] = useState(false);
  const watchOpen = !watchHidden && (watchRequested || !!party.state?.videoId);
  const watchVideo = (videoId: string) => {
    setWatchHidden(false);
    setWatchRequested(true);
    const url = `https://www.youtube.com/watch?v=${videoId}`;
    const action = canControlWatch(party.state, room, me, chat.members) ? 'load' : 'queue';
    party.control({ action, url }).catch(() => {});
  };
  const cast = room.era?.cast ?? [];
  const firstName = cast[0]?.name;
  const lesson = room.era?.lesson ?? null;
  const lessonRound = useLessonRound(room, chat.joinCount);

  return (
    <div className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col" aria-label={room.topic}>
        <header className="flex items-center gap-2 border-b border-ink-700 px-3 py-2 sm:px-4">
          <Link to="/rooms" aria-label="Back to rooms" className="rounded-lg p-1.5 text-zinc-400 hover:bg-ink-800 hover:text-white">
            <ArrowLeft className="size-5" />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="flex items-center gap-1.5 truncate font-semibold">
              {room.isPrivate && <Lock className="size-3.5 shrink-0 text-zinc-400" aria-label="Private room" />}
              <span className="truncate">{room.topic}</span>
            </h1>
            <p className="truncate text-xs text-zinc-500">
              {room.era && (
                <span className="mr-1.5 inline-flex items-center gap-1 text-amber-300/90">
                  <Hourglass className="size-3" aria-hidden /> {room.era.label}, {room.era.year}
                  {lesson && ' · Lesson'} ·
                </span>
              )}
              by{' '}
              <Link to={`/u/${room.owner.username}`} className="hover:text-zinc-300 hover:underline">
                {room.owner.username}
              </Link>
            </p>
          </div>
          <IconButton
            label={watchOpen ? 'Hide the watch party' : 'Watch together'}
            onClick={() => {
              if (watchOpen) {
                setWatchHidden(true);
              } else {
                setWatchHidden(false);
                setWatchRequested(true);
              }
            }}
          >
            <Tv className={cn('size-5', watchOpen && 'text-red-400')} />
          </IconButton>
          <IconButton label="Invite friends" onClick={() => setInviteOpen(true)}>
            <UserPlus className="size-5" />
          </IconButton>
          <button
            onClick={() => setMembersOpen(true)}
            aria-label={`${chat.members.length} people here${cast.length ? `, ${cast.length} characters` : ''}`}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-zinc-300 hover:bg-ink-700 lg:hidden"
          >
            <Users className="size-4" aria-hidden /> {chat.members.length}
          </button>
        </header>

        {lesson && (
          <LessonBar
            lesson={lesson}
            round={lessonRound.round}
            canStop={me.id === room.owner.id || me.id === lessonRound.round?.startedBy.id}
            onStart={lessonRound.start}
            onStop={lessonRound.stop}
          />
        )}

        {watchOpen && <WatchParty room={room} me={me} members={chat.members} party={party} />}

        {chat.status === 'loading' ? (
          <Spinner className="flex-1" label="Loading messages" />
        ) : chat.status === 'error' ? (
          <div className="flex-1 p-6">
            <ErrorNotice>{chat.error}</ErrorNotice>
          </div>
        ) : (
          <MessageList
            messages={chat.messages}
            myId={me.id}
            hasMore={chat.hasMore}
            loadingOlder={chat.loadingOlder}
            onLoadOlder={() => void chat.loadOlder()}
            streams={chat.streams}
            ownerId={room.owner.id}
            onDelete={(message) => chat.deleteMessage(message, message.author?.id === me.id ? 'author' : 'owner')}
            onReport={setReporting}
            onWatchVideo={watchVideo}
            guideId={lesson?.guide.id}
            emptyHint={
              firstName
                ? `It's ${room.era?.year}. Say hi, or @${firstName} to talk to a character.`
                : undefined
            }
          />
        )}

        <TypingIndicator typing={chat.typing} />
        <Composer
          roomId={room.id}
          topic={room.topic}
          placeholder={firstName ? `Message ${room.topic} (@${firstName} to talk to a character)` : undefined}
          onSend={chat.send}
          onTyping={chat.notifyTyping}
        />
      </section>

      <aside className="hidden w-60 shrink-0 border-l border-ink-700 lg:block" aria-label="People here">
        <MemberList members={chat.members} cast={cast} guide={lesson?.guide} ownerId={room.owner.id} />
      </aside>

      {membersOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setMembersOpen(false)} aria-hidden />
          <aside className="absolute inset-y-0 right-0 w-72 max-w-[85vw] border-l border-ink-700 bg-ink-950 shadow-2xl" aria-label="People here">
            <MemberList
              members={chat.members}
              cast={cast}
              guide={lesson?.guide}
              ownerId={room.owner.id}
              onClose={() => setMembersOpen(false)}
            />
          </aside>
        </div>
      )}

      <InviteDialog room={room} open={inviteOpen} onClose={() => setInviteOpen(false)} />
      <ReportDialog message={reporting} onReport={chat.reportMessage} onClose={() => setReporting(null)} />
    </div>
  );
}

function ReportDialog({
  message,
  onReport,
  onClose,
}: {
  message: ChatMessage | null;
  onReport: (message: ChatMessage, reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const report = useMutation({
    mutationFn: (target: ChatMessage) => onReport(target, reason.trim()),
    onSuccess: () => {
      toast("Thanks for reporting it. We'll take a look.");
      setReason('');
      onClose();
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (message) report.mutate(message);
  };

  return (
    <Modal open={message !== null} onClose={onClose} title="Report message">
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        {message && (
          <blockquote className="max-h-32 overflow-hidden rounded-lg border-l-2 border-ink-600 bg-ink-900 px-3 py-2 text-sm text-zinc-300">
            <span className="font-semibold text-zinc-100">{message.author?.username}</span>{' '}
            {message.body || (message.attachment ? '[image or video]' : message.youtubeId ? '[YouTube video]' : '')}
          </blockquote>
        )}
        <p className="text-sm text-zinc-400">
          Reported messages are reviewed straight away. If several people report the same message, it's removed.
        </p>
        {report.error && <ErrorNotice>{errorMessage(report.error)}</ErrorNotice>}
        <Field
          label="What's wrong with it? (optional)"
          value={reason}
          maxLength={200}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. harassment, spam"
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={report.isPending}>
            Report
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function TypingIndicator({ typing }: { typing: TypingUser[] }) {
  const names = typing.map((t) => t.user.username);
  let text = '';
  if (names.length === 1) text = `${names[0]} is typing…`;
  else if (names.length === 2) text = `${names[0]} and ${names[1]} are typing…`;
  else if (names.length > 2) text = 'Several people are typing…';
  return (
    <div className="h-5 px-5 text-xs text-zinc-400" aria-live="polite">
      {text}
    </div>
  );
}

function MemberList({
  members,
  cast,
  guide,
  ownerId,
  onClose,
}: {
  members: UserSummary[];
  cast: BotCharacter[];
  /** Lesson rooms' present-day guide. */
  guide?: BotCharacter;
  ownerId: string;
  onClose?: () => void;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-4 pt-4 pb-2">
        <h2 className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">Here now · {members.length}</h2>
        {onClose && (
          <IconButton label="Close" onClick={onClose} className="size-8">
            <X className="size-4" />
          </IconButton>
        )}
      </div>
      <ul className="scrollbar-thin flex-1 overflow-y-auto px-2 pb-4">
        {members.map((member) => (
          <li key={member.id}>
            <Link
              to={`/u/${member.username}`}
              className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-zinc-200 hover:bg-ink-800"
            >
              <span className="relative">
                <Avatar user={member} size="sm" />
                <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-ink-950 bg-emerald-400" aria-hidden />
              </span>
              <span className="truncate">{member.username}</span>
              {member.id === ownerId && <Crown className="size-3.5 shrink-0 text-amber-400" aria-label="Room owner" />}
            </Link>
          </li>
        ))}
        {cast.length > 0 && (
          <>
            <li className="px-2 pt-4 pb-2">
              <h2 className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">Characters · {cast.length + (guide ? 1 : 0)}</h2>
            </li>
            {[...(guide ? [guide] : []), ...cast].map((character) => (
              <li key={character.id}>
                <Link
                  to={`/u/${character.username}`}
                  className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-zinc-200 hover:bg-ink-800"
                >
                  <Avatar user={character} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate">{character.username}</span>
                      {character === guide ? <GuideBadge /> : <AiBadge />}
                    </span>
                    <span className="block truncate text-xs text-zinc-500">{character.tagline}</span>
                  </span>
                </Link>
              </li>
            ))}
          </>
        )}
      </ul>
    </div>
  );
}

type InviteState = { state: 'sending' } | { state: 'sent' } | { state: 'error'; message: string };

function InviteDialog({ room, open, onClose }: { room: RoomSummary; open: boolean; onClose: () => void }) {
  const friends = useFriends();
  const [invites, setInvites] = useState<Record<string, InviteState>>({});

  const invite = async (friend: Friend) => {
    setInvites((current) => ({ ...current, [friend.id]: { state: 'sending' } }));
    try {
      await api<void>(`/rooms/${room.id}/invites`, { method: 'POST', json: { username: friend.username } });
      setInvites((current) => ({ ...current, [friend.id]: { state: 'sent' } }));
    } catch (error) {
      setInvites((current) => ({ ...current, [friend.id]: { state: 'error', message: errorMessage(error) } }));
    }
  };

  const list = [...(friends.data?.friends ?? [])].sort(
    (a, b) => Number(b.online) - Number(a.online) || a.username.localeCompare(b.username),
  );

  return (
    <Modal open={open} onClose={onClose} title="Invite friends">
      {room.isPrivate && <p className="-mt-2 text-sm text-zinc-400">Friends you invite can join without the password.</p>}
      {friends.isPending ? (
        <Spinner />
      ) : list.length === 0 ? (
        <p className="py-6 text-center text-sm text-zinc-400">
          You haven't added any friends yet.{' '}
          <Link to="/friends" className="text-violet-300 hover:text-violet-200">
            Find some
          </Link>
        </p>
      ) : (
        <ul className="scrollbar-thin -mx-2 max-h-80 overflow-y-auto">
          {list.map((friend) => {
            const status = invites[friend.id];
            return (
              <li key={friend.id} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-ink-800">
                <span className="relative">
                  <Avatar user={friend} size="sm" />
                  {friend.online && (
                    <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-ink-850 bg-emerald-400" aria-hidden />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{friend.username}</p>
                  {status?.state === 'error' && <p className="text-xs text-rose-400">{status.message}</p>}
                </div>
                <Button
                  size="sm"
                  variant={status?.state === 'sent' ? 'secondary' : 'primary'}
                  loading={status?.state === 'sending'}
                  disabled={status?.state === 'sent'}
                  onClick={() => void invite(friend)}
                >
                  {status?.state === 'sent' ? 'Invited' : 'Invite'}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}
