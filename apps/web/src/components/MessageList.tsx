import type { BotStream, ChatMessage } from '@chatit/shared';
import { ArrowDown, Flag, LoaderCircle, MessagesSquare, Trash2 } from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { cn, formatDay, formatTime } from '../lib/format';
import { MessageBody } from './Media';
import { AiBadge, Avatar, EmptyState, GuideBadge } from './ui';

const GROUP_WINDOW_MS = 5 * 60 * 1000;
const NEAR_BOTTOM_PX = 120;
const NEAR_TOP_PX = 300;

// Browsers with scroll anchoring keep the view steady when older messages are
// added above it; Safari doesn't support it, so we compensate by hand there.
const nativeScrollAnchoring = typeof CSS !== 'undefined' && CSS.supports('overflow-anchor', 'auto');

function startsGroup(message: ChatMessage, previous: ChatMessage | undefined): boolean {
  if (!previous || !message.author || previous.author?.id !== message.author.id) return true;
  if (formatDay(previous.createdAt) !== formatDay(message.createdAt)) return true;
  return new Date(message.createdAt).getTime() - new Date(previous.createdAt).getTime() > GROUP_WINDOW_MS;
}

interface MessageListProps {
  messages: ChatMessage[];
  myId: string;
  hasMore: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  /** AI characters' replies while they're being written. */
  streams?: BotStream[];
  emptyHint?: string;
  /** The room owner can delete anyone's messages. */
  ownerId?: string;
  onDelete?: (message: ChatMessage) => Promise<void>;
  onReport?: (message: ChatMessage) => void;
  /** Plays a shared YouTube video in the room's watch party. */
  onWatchVideo?: (videoId: string) => void;
  /** Lesson rooms: the present-day guide's account, whose messages are marked as such. */
  guideId?: string;
}

export function MessageList({
  messages,
  myId,
  hasMore,
  loadingOlder,
  onLoadOlder,
  streams = [],
  emptyHint,
  ownerId,
  onDelete,
  onReport,
  onWatchVideo,
  guideId,
}: MessageListProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const previous = useRef<{ firstId?: number; lastId?: number; scrollHeight: number }>({ scrollHeight: 0 });
  const [unseen, setUnseen] = useState(0);

  const scrollToBottom = (smooth = false) => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'instant' });
  };

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    if (atBottom.current) setUnseen(0);
    if (el.scrollTop < NEAR_TOP_PX && hasMore && !loadingOlder) onLoadOlder();
    previous.current.scrollHeight = el.scrollHeight;
  };

  // Decide where the view goes when the message list changes.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const before = previous.current;
    const firstId = messages[0]?.id;
    const lastId = messages.at(-1)?.id;

    if (before.firstId !== undefined && firstId !== before.firstId && lastId === before.lastId) {
      // Older messages were added above.
      if (!nativeScrollAnchoring) el.scrollTop += el.scrollHeight - before.scrollHeight;
    } else if (lastId !== before.lastId) {
      const newest = messages.at(-1);
      if (before.lastId === undefined || atBottom.current || newest?.author?.id === myId) {
        el.scrollTop = el.scrollHeight;
        atBottom.current = true;
      } else {
        const added = messages.filter((m) => m.id > (before.lastId ?? 0)).length;
        setUnseen((count) => count + added);
      }
    }
    previous.current = { firstId, lastId, scrollHeight: el.scrollHeight };
  }, [messages, myId]);

  // Images and videos change height as they load: stay pinned to the bottom if we were there.
  useEffect(() => {
    const el = scroller.current;
    const inner = content.current;
    if (!el || !inner) return;
    const observer = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
      previous.current.scrollHeight = el.scrollHeight;
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scroller} onScroll={onScroll} className="scrollbar-thin h-full overflow-y-auto">
        <div ref={content} className="flex min-h-full flex-col justify-end px-4 py-4">
          {hasMore ? (
            <div className="flex justify-center py-3">
              <button
                onClick={onLoadOlder}
                disabled={loadingOlder}
                className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs text-zinc-400 hover:bg-ink-800 hover:text-zinc-200"
              >
                {loadingOlder && <LoaderCircle className="size-3.5 animate-spin" aria-hidden />}
                {loadingOlder ? 'Loading older messages' : 'Load older messages'}
              </button>
            </div>
          ) : (
            messages.length > 0 && <p className="py-6 text-center text-xs text-zinc-500">This is the start of the room.</p>
          )}

          {messages.length === 0 && streams.length === 0 && (
            <EmptyState icon={<MessagesSquare className="size-10" />} title="No messages yet">
              {emptyHint ?? 'Say hi, drop an image or clip, or paste a YouTube link.'}
            </EmptyState>
          )}

          <ol className="flex flex-col" aria-label="Messages">
            {messages.map((message, index) => {
              const prev = messages[index - 1];
              const newDay = !prev || formatDay(prev.createdAt) !== formatDay(message.createdAt);
              const groupStart = newDay || startsGroup(message, prev);
              return (
                <Fragment key={message.id}>
                  {newDay && (
                    <li className="my-4 flex items-center gap-3 text-xs font-medium text-zinc-500" aria-hidden>
                      <span className="h-px flex-1 bg-ink-700" />
                      {formatDay(message.createdAt)}
                      <span className="h-px flex-1 bg-ink-700" />
                    </li>
                  )}
                  <MessageRow
                    message={message}
                    groupStart={groupStart}
                    canDelete={!!onDelete && !message.removed && (message.author?.id === myId || ownerId === myId)}
                    canReport={!!onReport && !message.removed && !!message.author && message.author.id !== myId}
                    onDelete={onDelete}
                    onReport={onReport}
                    onWatchVideo={onWatchVideo}
                    isGuide={!!guideId && message.author?.id === guideId}
                  />
                </Fragment>
              );
            })}
            {streams.map((stream) => (
              <StreamingRow key={stream.streamId} stream={stream} isGuide={!!guideId && stream.bot.id === guideId} />
            ))}
          </ol>
        </div>
      </div>

      {unseen > 0 && (
        <button
          onClick={() => {
            setUnseen(0);
            scrollToBottom(true);
          }}
          className="absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-violet-600 px-3 py-1.5 text-xs font-medium text-white shadow-lg hover:bg-violet-500"
        >
          <ArrowDown className="size-3.5" aria-hidden />
          {unseen === 1 ? '1 new message' : `${unseen} new messages`}
        </button>
      )}
    </div>
  );
}

interface MessageRowProps {
  message: ChatMessage;
  groupStart: boolean;
  canDelete: boolean;
  canReport: boolean;
  onDelete?: (message: ChatMessage) => Promise<void>;
  onReport?: (message: ChatMessage) => void;
  onWatchVideo?: (videoId: string) => void;
  isGuide?: boolean;
}

function MessageRow({ message, groupStart, canDelete, canReport, onDelete, onReport, onWatchVideo, isGuide }: MessageRowProps) {
  const author = message.author;
  const time = formatTime(message.createdAt);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const confirmDelete = async () => {
    if (!onDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDelete(message);
      setConfirming(false);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Couldn't delete that message");
    } finally {
      setDeleting(false);
    }
  };

  return (
    // tabIndex -1: on touch screens, which have no hover, tapping a message focuses it and shows its tools.
    <li
      tabIndex={-1}
      className={cn(
        'group relative flex gap-3 rounded-lg px-2 py-0.5 outline-none hover:bg-ink-900/70',
        groupStart && 'mt-3 pt-1',
        isGuide && 'bg-amber-400/[0.04]',
      )}
    >
      {(canDelete || canReport) && !confirming && (
        // Faded out rather than hidden, so keyboard users can still tab to the buttons.
        <div className="pointer-events-none absolute -top-3 right-2 flex items-center gap-0.5 rounded-lg border border-ink-700 bg-ink-850 p-0.5 opacity-0 shadow-lg group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100">
          {canReport && (
            <button
              type="button"
              onClick={() => onReport?.(message)}
              aria-label="Report message"
              title="Report"
              className="rounded-md p-1.5 text-zinc-400 hover:bg-ink-700 hover:text-amber-300"
            >
              <Flag className="size-3.5" />
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              aria-label="Delete message"
              title="Delete"
              className="rounded-md p-1.5 text-zinc-400 hover:bg-ink-700 hover:text-rose-400"
            >
              <Trash2 className="size-3.5" />
            </button>
          )}
        </div>
      )}
      <div className="w-9 shrink-0">
        {groupStart ? (
          author ? (
            <Link to={`/u/${author.username}`} aria-label={`${author.username}'s profile`}>
              <Avatar user={author} size="md" className="size-9" />
            </Link>
          ) : (
            <Avatar user={{ id: 'deleted', username: '?', avatarUrl: null, isBot: false }} size="md" className="size-9" />
          )
        ) : (
          <time
            dateTime={message.createdAt}
            className="invisible block pt-1 text-right text-[10px] leading-5 text-zinc-500 group-hover:visible"
          >
            {time}
          </time>
        )}
      </div>
      <div className="min-w-0 flex-1">
        {groupStart && (
          <div className="flex items-baseline gap-2">
            {author ? (
              <>
                <Link to={`/u/${author.username}`} className="text-sm font-semibold text-zinc-100 hover:underline">
                  {author.username}
                </Link>
                {isGuide ? <GuideBadge /> : author.isBot && <AiBadge />}
              </>
            ) : (
              <span className="text-sm font-semibold text-zinc-500">Deleted user</span>
            )}
            <time dateTime={message.createdAt} className="text-xs text-zinc-500">
              {time}
            </time>
          </div>
        )}
        <div className="text-[15px] leading-relaxed text-zinc-200">
          <MessageBody message={message} onWatchVideo={onWatchVideo} />
        </div>
        {confirming && (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs" role="group" aria-label="Confirm delete">
            <span className="text-zinc-400">Delete this message for everyone?</span>
            <button
              type="button"
              onClick={() => void confirmDelete()}
              disabled={deleting}
              className="rounded-md bg-rose-600 px-2 py-1 font-medium text-white hover:bg-rose-500 disabled:opacity-60"
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="rounded-md px-2 py-1 text-zinc-300 hover:bg-ink-700">
              Cancel
            </button>
            {deleteError && <span className="text-rose-400">{deleteError}</span>}
          </div>
        )}
      </div>
    </li>
  );
}

/** A character's reply as it's being written; replaced by the saved message when it's done. */
function StreamingRow({ stream, isGuide }: { stream: BotStream; isGuide: boolean }) {
  const { bot, text } = stream;
  return (
    <li
      className={cn('mt-3 flex gap-3 rounded-lg px-2 py-0.5 pt-1', isGuide && 'bg-amber-400/[0.04]')}
      aria-live="polite"
      aria-busy="true"
    >
      <div className="w-9 shrink-0">
        <Avatar user={bot} size="md" className="size-9" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="text-sm font-semibold text-zinc-100">{bot.username}</span>
          {isGuide ? <GuideBadge /> : <AiBadge />}
        </div>
        <div className="text-[15px] leading-relaxed whitespace-pre-wrap text-zinc-200">
          {text ? (
            <>
              {text}
              <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-violet-300/70 align-middle" aria-hidden />
            </>
          ) : (
            <span className="text-sm text-zinc-500">{bot.username} is typing…</span>
          )}
        </div>
      </div>
    </li>
  );
}
