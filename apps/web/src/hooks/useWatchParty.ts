import type { WatchControl, WatchState } from '@chatit/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getSocket } from '../lib/socket';

const RESYNC_MS = 30_000;

/**
 * A room's watch party: the shared player state, the server's clock (so every
 * player agrees on "now"), and sending control actions. Refetches on every
 * (re)join and every 30 seconds to correct clock drift.
 */
export function useWatchParty(roomId: string, joinCount: number, enabled: boolean) {
  const [state, setState] = useState<WatchState | null>(null);
  /** Server clock minus local clock, in ms. */
  const offset = useRef(0);

  useEffect(() => {
    if (!enabled || joinCount === 0) return;
    const socket = getSocket();
    let active = true;
    /** Counts broadcasts, so a refresh doesn't replace a newer state that arrived while it was in flight. */
    let broadcasts = 0;

    const refresh = async () => {
      const sent = Date.now();
      const seen = broadcasts;
      try {
        const result = await socket.timeout(10_000).emitWithAck('watch:get', { roomId });
        const received = Date.now();
        if (!active || !result.ok) return;
        // Assume the reply took as long to come back as the request took to arrive.
        offset.current = result.now - (sent + received) / 2;
        if (broadcasts === seen) setState(result.state);
      } catch {
        // Timed out; the next refresh tries again.
      }
    };
    const onState = (next: WatchState) => {
      if (next.roomId !== roomId) return;
      broadcasts++;
      setState(next);
    };

    socket.on('watch:state', onState);
    void refresh();
    const timer = setInterval(() => void refresh(), RESYNC_MS);
    return () => {
      active = false;
      clearInterval(timer);
      socket.off('watch:state', onState);
    };
  }, [roomId, joinCount, enabled]);

  const serverNow = useCallback(() => Date.now() + offset.current, []);

  const control = useCallback(
    async (input: WatchControl) => {
      let result;
      try {
        result = await getSocket().timeout(10_000).emitWithAck('watch:control', { roomId, ...input });
      } catch {
        throw new Error('The server took too long to answer. Try again.');
      }
      if (!result.ok) throw new Error(result.error);
      setState(result.state);
      return result.state;
    },
    [roomId],
  );

  return { state, serverNow, control };
}
