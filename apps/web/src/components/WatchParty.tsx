import type { Me, RoomSummary, UserSummary, WatchControl, WatchState } from '@chatit/shared';
import {
  ListVideo,
  Maximize,
  Pause,
  Play,
  RefreshCw,
  SkipForward,
  Square,
  Tv,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  createYouTubePlayer,
  DRIFT_TOLERANCE,
  expectedPosition,
  formatClock,
  type PlayerFactory,
  type VideoPlayer,
} from '../lib/watch';

export interface WatchPartyHandle {
  state: WatchState | null;
  serverNow: () => number;
  control: (input: WatchControl) => Promise<WatchState>;
}

const ACTION_TEXT: Partial<Record<WatchControl['action'], string>> = {
  play: 'pressed play',
  pause: 'paused',
  seek: 'moved the video',
  load: 'started a new video',
  queue: 'added a video',
  next: 'moved on to the next video',
  stop: 'stopped the video',
  dequeue: 'removed a video from the queue',
};

/** Who may control playback: the owner, everyone if they allow it, and anyone while the owner is away. */
export function canControlWatch(state: WatchState | null, room: RoomSummary, me: Me, members: UserSummary[]): boolean {
  if (me.id === room.owner.id) return true;
  if (state?.control === 'everyone') return true;
  return !members.some((member) => member.id === room.owner.id);
}

interface WatchPartyProps {
  room: RoomSummary;
  me: Me;
  members: UserSummary[];
  party: WatchPartyHandle;
  /** Tests pass a fake player. */
  createPlayer?: PlayerFactory;
}

/**
 * A YouTube player everyone in the room watches together. Playback follows
 * the room's shared state; the controls below the video send changes to it.
 * YouTube's own controls are hidden so nobody drifts off on their own.
 */
export function WatchParty({ room, me, members, party, createPlayer = createYouTubePlayer }: WatchPartyProps) {
  const { state, serverNow, control } = party;
  const host = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const player = useRef<VideoPlayer | null>(null);
  const loadedVideo = useRef<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  /** Browsers only play sound after a click, so viewers join with one. */
  const [joined, setJoined] = useState(false);
  const joinedRef = useRef(joined);
  joinedRef.current = joined;
  const [, setTick] = useState(0);
  const [scrub, setScrub] = useState<number | null>(null);
  const [volume, setVolume] = useState(80);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [queueOpen, setQueueOpen] = useState(false);

  const canControl = canControlWatch(state, room, me, members);

  /** Brings the local player in line with the room. */
  const sync = useCallback(() => {
    const p = player.current;
    const s = stateRef.current;
    if (!p || !s) return;
    if (!s.videoId) {
      if (loadedVideo.current) p.pause();
      loadedVideo.current = null;
      return;
    }
    const target = expectedPosition(s, serverNow());
    const shouldPlay = s.playing && joinedRef.current;
    if (loadedVideo.current !== s.videoId) {
      loadedVideo.current = s.videoId;
      p.load(s.videoId, target, shouldPlay);
      return;
    }
    const duration = p.duration();
    const pastEnd = duration > 0 && target > duration - 0.5;
    if (!pastEnd && Math.abs(p.currentTime() - target) > DRIFT_TOLERANCE) p.seek(target);
    if (shouldPlay && !pastEnd && !p.isPlaying()) p.play();
    if (!s.playing && p.isPlaying()) p.pause();
  }, [serverNow]);

  /** Sends an action; resolves false (showing the error) if the server refused it. */
  const send = useCallback(
    async (input: WatchControl) => {
      setError(null);
      try {
        await control(input);
        return true;
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Something went wrong');
        return false;
      }
    },
    [control],
  );

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const created = createPlayer(element, {
      onReady: () => sync(),
      onEnded: () => {
        const videoId = stateRef.current?.videoId;
        if (videoId) void control({ action: 'ended', videoId }).catch(() => {});
      },
      onChange: () => setTick((tick) => tick + 1),
      onBlocked: () => setJoined(false),
    });
    player.current = created;
    return () => {
      created.destroy();
      player.current = null;
      loadedVideo.current = null;
    };
  }, [createPlayer, sync, control]);

  // Follow every change, and check for drift once a second.
  useEffect(() => sync(), [state, joined, sync]);
  useEffect(() => {
    const timer = setInterval(() => {
      sync();
      setTick((tick) => tick + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [sync]);

  const join = () => {
    setJoined(true);
    joinedRef.current = true;
    player.current?.setMuted(muted);
    player.current?.setVolume(volume);
    // Inside the click, so the browser lets it play with sound.
    sync();
  };

  const togglePlay = () => {
    const p = player.current;
    if (!state?.videoId || !p) return;
    if (!joined) join();
    void send({ action: state.playing ? 'pause' : 'play', position: p.currentTime() });
  };

  const commitSeek = () => {
    if (scrub === null) return;
    const position = scrub;
    setScrub(null);
    void send({ action: 'seek', position });
  };

  const changeVolume = (value: number) => {
    setVolume(value);
    player.current?.setVolume(value);
    if (value > 0 && muted) {
      setMuted(false);
      player.current?.setMuted(false);
    }
  };

  const toggleMute = () => {
    player.current?.setMuted(!muted);
    setMuted(!muted);
  };

  const submitLink = (event: FormEvent, action: 'load' | 'queue') => {
    event.preventDefault();
    const url = link.trim();
    if (!url) return;
    if (!joined) join();
    // Keep the link on a refusal, so a typo can be fixed rather than pasted again.
    void send({ action, url }).then((sent) => sent && setLink(''));
  };

  const p = player.current;
  const duration = p?.duration() ?? 0;
  const current = scrub ?? (state ? Math.min(expectedPosition(state, serverNow()), duration || Infinity) : 0);
  const controlNote = canControl
    ? me.id === room.owner.id
      ? state?.control === 'everyone'
        ? 'Everyone can control playback'
        : "You're in control"
      : state?.control === 'everyone'
        ? 'Everyone can control playback'
        : `${room.owner.username} is away, so anyone can control playback`
    : `${room.owner.username} controls playback`;
  const lastAction = state?.lastAction;
  const lastText = lastAction && ACTION_TEXT[lastAction.action];

  return (
    <section className="border-b border-ink-700 bg-black/40 p-3" aria-label="Watch party">
      <div className="mx-auto flex max-w-[min(48rem,calc(40vh*16/9))] flex-col gap-2">
        <div ref={frame} className="relative aspect-video w-full overflow-hidden rounded-xl bg-black">
          <div ref={host} className="absolute inset-0 [&>*]:size-full" />
          {/* Catches clicks so YouTube's own play/pause doesn't knock this player out of sync. */}
          <div className="absolute inset-0" onClick={canControl ? togglePlay : undefined} aria-hidden />
          {!state?.videoId ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-sm text-zinc-400">
              <Tv className="size-8 text-zinc-500" aria-hidden />
              Nothing's playing. Paste a YouTube link below to watch together.
            </div>
          ) : (
            !joined && (
              <button
                type="button"
                onClick={join}
                className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/55 text-white"
              >
                <span className="flex size-16 items-center justify-center rounded-full bg-red-600 shadow-lg">
                  <Play className="ml-1 size-7 fill-white" aria-hidden />
                </span>
                <span className="text-sm font-medium">Join the watch party</span>
              </button>
            )
          )}
        </div>

        {state?.videoId && (
          <div className="flex flex-col gap-1.5">
            <input
              type="range"
              aria-label="Seek"
              min={0}
              max={Math.max(1, Math.floor(duration))}
              step={1}
              value={Math.floor(current)}
              disabled={!canControl || duration === 0}
              onChange={(event) => setScrub(Number(event.target.value))}
              onPointerUp={commitSeek}
              onKeyUp={commitSeek}
              className="h-1.5 w-full cursor-pointer accent-red-500 disabled:cursor-default"
            />
            <div className="flex items-center gap-1 text-zinc-300">
              <ControlButton label={state.playing ? 'Pause' : 'Play'} onClick={togglePlay} disabled={!canControl}>
                {state.playing ? <Pause className="size-4" /> : <Play className="size-4" />}
              </ControlButton>
              <ControlButton
                label="Next video"
                onClick={() => void send({ action: 'next' })}
                disabled={!canControl || state.queue.length === 0}
              >
                <SkipForward className="size-4" />
              </ControlButton>
              <ControlButton label="Stop the watch party" onClick={() => void send({ action: 'stop' })} disabled={!canControl}>
                <Square className="size-3.5" />
              </ControlButton>
              <span className="ml-1 font-mono text-xs text-zinc-400 tabular-nums">
                {formatClock(current)} / {formatClock(duration)}
              </span>
              <span className="flex-1" />
              <ControlButton label={muted ? 'Unmute' : 'Mute'} onClick={toggleMute}>
                {muted || volume === 0 ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
              </ControlButton>
              <input
                type="range"
                aria-label="Volume"
                min={0}
                max={100}
                value={muted ? 0 : volume}
                onChange={(event) => changeVolume(Number(event.target.value))}
                className="hidden w-20 accent-zinc-300 sm:block"
              />
              <ControlButton label="Resync" onClick={sync}>
                <RefreshCw className="size-4" />
              </ControlButton>
              <ControlButton label="Full screen" onClick={() => void frame.current?.requestFullscreen?.()}>
                <Maximize className="size-4" />
              </ControlButton>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
          {state?.title && <span className="truncate font-medium text-zinc-300">{state.title}</span>}
          <span className="inline-flex items-center gap-1">
            <Users className="size-3" aria-hidden /> {controlNote}
          </span>
          {lastAction && lastText && (
            <span>
              {lastAction.by.id === me.id ? 'You' : lastAction.by.username} {lastText}
            </span>
          )}
          <span className="flex-1" />
          {me.id === room.owner.id && (
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={state?.control === 'everyone'}
                onChange={(event) => void send({ action: 'setControl', control: event.target.checked ? 'everyone' : 'owner' })}
                className="accent-violet-500"
              />
              Let everyone control
            </label>
          )}
          <button
            type="button"
            onClick={() => setQueueOpen((open) => !open)}
            aria-expanded={queueOpen}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-ink-800 hover:text-zinc-300"
          >
            <ListVideo className="size-3.5" aria-hidden /> Up next{state?.queue.length ? ` · ${state.queue.length}` : ''}
          </button>
        </div>

        {(queueOpen || !state?.videoId) && (
          <div className="flex flex-col gap-2 rounded-lg border border-ink-700 bg-ink-900/80 p-2">
            <form className="flex gap-2" onSubmit={(event) => submitLink(event, canControl ? 'load' : 'queue')}>
              <input
                type="url"
                value={link}
                onChange={(event) => setLink(event.target.value)}
                placeholder="Paste a YouTube link"
                aria-label="YouTube link"
                className="min-w-0 flex-1 rounded-md border border-ink-600 bg-ink-950 px-2.5 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none"
              />
              {canControl && (
                <button type="submit" className="rounded-md bg-red-600 px-2.5 py-1.5 text-sm font-medium text-white hover:bg-red-500">
                  Play now
                </button>
              )}
              <button
                type="button"
                onClick={(event) => submitLink(event, 'queue')}
                className="rounded-md bg-ink-700 px-2.5 py-1.5 text-sm font-medium text-zinc-100 hover:bg-ink-600"
              >
                Add to queue
              </button>
            </form>
            {state && !state.videoId && state.queue.length > 0 && canControl && (
              <button
                type="button"
                onClick={() => {
                  if (!joined) join();
                  void send({ action: 'next' });
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-md bg-red-600 px-2.5 py-1.5 text-sm font-medium text-white hover:bg-red-500"
              >
                <Play className="size-3.5 fill-white" aria-hidden /> Play the queue
              </button>
            )}
            {state && state.queue.length > 0 && (
              <ol className="flex flex-col gap-1" aria-label="Up next">
                {state.queue.map((video, index) => (
                  <li key={video.key} className="flex items-center gap-2 text-sm">
                    <span className="w-4 text-right text-xs text-zinc-500">{index + 1}</span>
                    <img src={`https://i.ytimg.com/vi/${video.videoId}/default.jpg`} alt="" className="h-7 w-12 rounded object-cover" />
                    <span className="min-w-0 flex-1 truncate text-zinc-200">{video.title ?? video.videoId}</span>
                    <span className="hidden text-xs text-zinc-500 sm:inline">{video.addedBy.username}</span>
                    {(canControl || video.addedBy.id === me.id) && (
                      <button
                        type="button"
                        onClick={() => void send({ action: 'dequeue', key: video.key })}
                        aria-label={`Remove ${video.title ?? 'video'} from the queue`}
                        className="rounded p-1 text-zinc-500 hover:bg-ink-700 hover:text-zinc-200"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="text-xs text-rose-400">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}

function ControlButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="rounded-md p-1.5 hover:bg-ink-700 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}
