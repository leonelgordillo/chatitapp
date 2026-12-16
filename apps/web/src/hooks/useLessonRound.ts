import type { LessonRound, RoomSummary, StartRoundInput } from '@chatit/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { getSocket } from '../lib/socket';

/**
 * A lesson room's guided round: what's under way (kept current by the server's
 * lesson:round events, and refetched after a reconnect in case some were
 * missed), and starting or stopping one.
 */
export function useLessonRound(room: RoomSummary, joinCount: number) {
  const [round, setRound] = useState<LessonRound | null>(room.era?.lesson?.round ?? null);
  /** Counts updates from the server, so a slower response doesn't overwrite a newer event. */
  const updates = useRef(0);
  const lesson = !!room.era?.lesson;

  useEffect(() => {
    if (!lesson || joinCount === 0) return;
    const socket = getSocket();
    let active = true;
    const onRound = (payload: { roomId: string; round: LessonRound | null }) => {
      if (payload.roomId !== room.id) return;
      updates.current++;
      setRound(payload.round);
    };
    socket.on('lesson:round', onRound);
    // After a reconnect, catch up on whatever happened while we were away.
    if (joinCount > 1) {
      const seen = updates.current;
      api<{ room: RoomSummary }>(`/rooms/${encodeURIComponent(room.id)}`)
        .then(({ room: latest }) => {
          if (active && updates.current === seen) setRound(latest.era?.lesson?.round ?? null);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
      socket.off('lesson:round', onRound);
    };
  }, [room.id, lesson, joinCount]);

  const start = useCallback(
    async (input: StartRoundInput) => {
      const seen = updates.current;
      const result = await api<{ round: LessonRound }>(`/rooms/${encodeURIComponent(room.id)}/round`, {
        method: 'POST',
        json: input,
      });
      if (updates.current === seen) setRound(result.round);
    },
    [room.id],
  );

  const stop = useCallback(async () => {
    await api(`/rooms/${encodeURIComponent(room.id)}/round`, { method: 'DELETE' });
    setRound(null);
  }, [room.id]);

  return { round, start, stop };
}
