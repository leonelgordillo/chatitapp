import type { WatchState } from '@chatit/shared';

/** How far a player may drift from the room before it's corrected, in seconds. */
export const DRIFT_TOLERANCE = 1.5;

/** Where the room's video should be right now (server clock). */
export function expectedPosition(state: Pick<WatchState, 'playing' | 'position' | 'serverTime'>, serverNow: number): number {
  return state.playing ? state.position + Math.max(0, serverNow - state.serverTime) / 1000 : state.position;
}

export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** The video player the watch party drives. The real one wraps YouTube's IFrame API; tests use a fake. */
export interface VideoPlayer {
  load(videoId: string, startSeconds: number, play: boolean): void;
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  currentTime(): number;
  duration(): number;
  isPlaying(): boolean;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  destroy(): void;
}

export interface PlayerEvents {
  onReady(): void;
  onEnded(): void;
  /** Playing, paused, buffering: the UI refreshes its controls. */
  onChange(): void;
  /** The browser refused to start playback without a click. */
  onBlocked(): void;
}

export type PlayerFactory = (host: HTMLElement, events: PlayerEvents) => VideoPlayer;

// ---- YouTube IFrame Player API ---------------------------------------------

interface YTPlayer {
  loadVideoById(options: { videoId: string; startSeconds: number }): void;
  cueVideoById(options: { videoId: string; startSeconds: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  destroy(): void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement,
    options: {
      host?: string;
      width?: string;
      height?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: () => void;
        onStateChange?: (event: { data: number }) => void;
        onAutoplayBlocked?: () => void;
      };
    },
  ) => YTPlayer;
  PlayerState: { ENDED: number; PLAYING: number; PAUSED: number; BUFFERING: number; CUED: number };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let api: Promise<YTNamespace> | null = null;

function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  api ??= new Promise<YTNamespace>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (window.YT) resolve(window.YT);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      api = null;
      reject(new Error("YouTube's player didn't load"));
    };
    document.head.append(script);
  });
  return api;
}

/**
 * A YouTube player with its own controls hidden (the watch party draws its
 * own), served from youtube-nocookie.com. Calls made before the player is
 * ready are remembered and applied once it is.
 */
export const createYouTubePlayer: PlayerFactory = (host, events) => {
  let player: YTPlayer | null = null;
  let states: YTNamespace['PlayerState'] | null = null;
  let pending: { videoId: string; start: number; play: boolean } | null = null;
  let destroyed = false;
  const mount = document.createElement('div');
  host.append(mount);

  void loadYouTubeApi()
    .then((YT) => {
      if (destroyed) return;
      states = YT.PlayerState;
      const created = new YT.Player(mount, {
        host: 'https://www.youtube-nocookie.com',
        width: '100%',
        height: '100%',
        playerVars: {
          controls: 0,
          disablekb: 1,
          fs: 0,
          iv_load_policy: 3,
          playsinline: 1,
          rel: 0,
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            player = created;
            if (pending) {
              const { videoId, start, play } = pending;
              pending = null;
              if (play) created.loadVideoById({ videoId, startSeconds: start });
              else created.cueVideoById({ videoId, startSeconds: start });
            }
            events.onReady();
          },
          onStateChange: ({ data }) => {
            if (data === YT.PlayerState.ENDED) events.onEnded();
            events.onChange();
          },
          onAutoplayBlocked: () => events.onBlocked(),
        },
      });
    })
    .catch(() => events.onBlocked());

  return {
    load(videoId, start, play) {
      if (!player) {
        pending = { videoId, start, play };
        return;
      }
      if (play) player.loadVideoById({ videoId, startSeconds: start });
      else player.cueVideoById({ videoId, startSeconds: start });
    },
    play: () => player?.playVideo(),
    pause: () => player?.pauseVideo(),
    seek: (seconds) => player?.seekTo(seconds, true),
    currentTime: () => player?.getCurrentTime() ?? pending?.start ?? 0,
    duration: () => player?.getDuration() ?? 0,
    isPlaying: () => {
      const state = player?.getPlayerState();
      return states !== null && (state === states.PLAYING || state === states.BUFFERING);
    },
    setVolume: (volume) => player?.setVolume(volume),
    setMuted: (muted) => (muted ? player?.mute() : player?.unMute()),
    destroy() {
      destroyed = true;
      player?.destroy();
      mount.remove();
    },
  };
};
