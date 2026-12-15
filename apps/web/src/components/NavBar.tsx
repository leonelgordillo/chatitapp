import type { AppNotification, Me } from '@chatit/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Bell, Inbox, LogOut, MessagesSquare, Plus, Trash2, User, Users, WifiOff, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink } from 'react-router';
import { useLogout } from '../hooks/auth';
import { keys, useFriends, useNotifications } from '../hooks/queries';
import { useConnectionStatus } from '../hooks/realtime';
import { api } from '../lib/api';
import { cn, timeAgo } from '../lib/format';
import { notificationLink, notificationText } from '../lib/notifications';
import { Avatar } from './ui';

const navLink = ({ isActive }: { isActive: boolean }) =>
  cn(
    'relative inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
    isActive ? 'bg-ink-700 text-white' : 'text-zinc-400 hover:bg-ink-800 hover:text-zinc-100',
  );

function CountBadge({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      className={cn(
        'inline-flex min-w-4.5 items-center justify-center rounded-full bg-violet-500 px-1 text-[10px] leading-4.5 font-bold text-white',
        className,
      )}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

/** Shows "Reconnecting" only if the connection stays down for a moment, to avoid flicker. */
function ConnectionIndicator() {
  const status = useConnectionStatus();
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (status !== 'connecting') {
      setShow(false);
      return;
    }
    const timer = setTimeout(() => setShow(true), 2000);
    return () => clearTimeout(timer);
  }, [status]);
  if (!show) return null;
  return (
    <span role="status" className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-300">
      <WifiOff className="size-3.5" aria-hidden /> Reconnecting…
    </span>
  );
}

export function NavBar({ me }: { me: Me }) {
  const friends = useFriends();
  const incoming = friends.data?.incoming.length ?? 0;

  return (
    <header className="sticky top-0 z-30 border-b border-ink-700 bg-ink-950/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-1 px-3 sm:gap-2 sm:px-4">
        <Link to="/rooms" className="mr-2 flex items-center gap-2 font-bold tracking-tight text-white">
          <img src="/favicon.png" alt="" className="size-7" />
          <span className="hidden sm:inline">Chat It</span>
        </Link>
        <nav className="flex items-center gap-1" aria-label="Main">
          <NavLink to="/rooms" end className={navLink}>
            <MessagesSquare className="size-4" aria-hidden />
            <span className="hidden sm:inline">Rooms</span>
          </NavLink>
          <NavLink to="/friends" className={navLink}>
            <Users className="size-4" aria-hidden />
            <span className="hidden sm:inline">Friends</span>
            <CountBadge count={incoming} />
          </NavLink>
        </nav>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <ConnectionIndicator />
          <Link
            to="/rooms/new"
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-2.5 py-1.5 text-sm font-medium text-white hover:bg-violet-500"
          >
            <Plus className="size-4" aria-hidden />
            <span className="hidden sm:inline">New room</span>
          </Link>
          <NotificationsMenu />
          <UserMenu me={me} />
        </div>
      </div>
    </header>
  );
}

const panel =
  'fixed top-14 right-2 bottom-auto left-auto m-0 w-[min(24rem,calc(100vw-1rem))] rounded-2xl border border-ink-600 bg-ink-850 p-0 text-zinc-100 shadow-2xl sm:right-4';

function NotificationsMenu() {
  const notifications = useNotifications();
  const queryClient = useQueryClient();
  const popover = useRef<HTMLDivElement>(null);
  const list = notifications.data ?? [];
  const unread = list.filter((n) => !n.read).length;

  const setCache = (update: (current: AppNotification[]) => AppNotification[]) =>
    queryClient.setQueryData<AppNotification[]>(keys.notifications, (current) => current && update(current));

  const markRead = useMutation({
    mutationFn: () => api<void>('/notifications/read', { method: 'POST' }),
    onSuccess: () => setCache((current) => current.map((n) => ({ ...n, read: true }))),
  });
  const dismiss = useMutation({
    mutationFn: (id: string) => api<void>(`/notifications/${id}`, { method: 'DELETE' }),
    onMutate: (id) => setCache((current) => current.filter((n) => n.id !== id)),
  });
  const clearAll = useMutation({
    mutationFn: () => api<void>('/notifications', { method: 'DELETE' }),
    onMutate: () => setCache(() => []),
  });

  const close = () => popover.current?.hidePopover?.();

  return (
    <>
      <button
        popoverTarget="notifications-menu"
        aria-label={unread ? `Notifications (${unread} unread)` : 'Notifications'}
        className="relative inline-flex size-9 items-center justify-center rounded-lg text-zinc-300 hover:bg-ink-700 hover:text-white"
      >
        <Bell className="size-5" />
        <CountBadge count={unread} className="absolute -top-0.5 -right-0.5" />
      </button>
      <div
        ref={popover}
        id="notifications-menu"
        popover="auto"
        className={panel}
        onToggle={(event) => {
          if (event.newState === 'open' && unread > 0) markRead.mutate();
        }}
      >
        <div className="flex items-center justify-between border-b border-ink-700 px-4 py-3">
          <h2 className="font-semibold">Notifications</h2>
          {list.length > 0 && (
            <button
              onClick={() => clearAll.mutate()}
              className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-100"
            >
              <Trash2 className="size-3.5" aria-hidden /> Clear all
            </button>
          )}
        </div>
        {list.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-sm text-zinc-500">
            <Inbox className="size-8" aria-hidden />
            You're all caught up.
          </div>
        ) : (
          <ul className="scrollbar-thin max-h-[60vh] overflow-y-auto py-1">
            {list.map((notification) => {
              const link = notificationLink(notification);
              return (
                <li key={notification.id} className="group flex items-start gap-3 px-4 py-2.5 hover:bg-ink-800">
                  {notification.actor && <Avatar user={notification.actor} size="sm" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-zinc-200">
                      {link ? (
                        <Link to={link.to} onClick={close} className="hover:underline">
                          {notificationText(notification)}
                        </Link>
                      ) : (
                        notificationText(notification)
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-500">{timeAgo(notification.createdAt)}</p>
                  </div>
                  {!notification.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-violet-400" aria-label="Unread" />}
                  <button
                    onClick={() => dismiss.mutate(notification.id)}
                    aria-label="Dismiss notification"
                    className="rounded p-0.5 text-zinc-500 opacity-0 group-hover:opacity-100 hover:text-zinc-200 focus:opacity-100"
                  >
                    <X className="size-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}

function UserMenu({ me }: { me: Me }) {
  const logout = useLogout();
  const popover = useRef<HTMLDivElement>(null);
  const close = () => popover.current?.hidePopover?.();
  const item = 'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-zinc-200 hover:bg-ink-700';

  return (
    <>
      <button popoverTarget="user-menu" aria-label="Account menu" className="rounded-full p-0.5 hover:ring-2 hover:ring-ink-600">
        <Avatar user={me} size="sm" />
      </button>
      <div ref={popover} id="user-menu" popover="auto" className={cn(panel, 'w-56 p-1.5')}>
        <div className="px-3 py-2">
          <p className="truncate text-sm font-semibold">{me.username}</p>
          <p className="truncate text-xs text-zinc-500">{me.email}</p>
        </div>
        <div className="my-1 h-px bg-ink-700" />
        <Link to={`/u/${me.username}`} onClick={close} className={item}>
          <User className="size-4 text-zinc-400" aria-hidden /> Profile & settings
        </Link>
        <Link to="/friends" onClick={close} className={item}>
          <Users className="size-4 text-zinc-400" aria-hidden /> Friends
        </Link>
        <button
          onClick={() => {
            close();
            logout.mutate();
          }}
          className={item}
        >
          <LogOut className="size-4 text-zinc-400" aria-hidden /> Sign out
        </button>
      </div>
    </>
  );
}
