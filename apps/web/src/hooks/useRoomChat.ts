import type { ChatMessage, MessagePage, RoomPresence, SendMessageInput, UserSummary } from '@chatit/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../lib/api';
import { getSocket } from '../lib/socket';

const PAGE_SIZE = 50;
const TYPING_VISIBLE_MS = 4000;
const TYPING_THROTTLE_MS = 2500;

export interface TypingUser {
  user: UserSummary;
  until: number;
}

/** Merges messages by id (deduping socket echoes and overlapping pages) in id order. */
function merge(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  if (incoming.length === 0) return current;
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/**
 * Everything a chat room needs: history with paging, live messages, who is
 * here, who is typing, and sending. Joins the room's socket channel on every
 * (re)connect and backfills anything missed while disconnected.
 */
export function useRoomChat(roomId: string, myId: string) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [members, setMembers] = useState<UserSummary[]>([]);
  const [typing, setTyping] = useState<TypingUser[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const joined = useRef(false);
  const newestId = useRef(0);
  const loadingOlderRef = useRef(false);
  const lastTypingSent = useRef(0);

  useEffect(() => {
    newestId.current = messages.at(-1)?.id ?? 0;
  }, [messages]);

  useEffect(() => {
    const socket = getSocket();
    let active = true;

    const loadLatest = async () => {
      try {
        const page = await api<MessagePage>(`/rooms/${roomId}/messages?limit=${PAGE_SIZE}`);
        if (!active) return;
        const newest = newestId.current;
        const oldestInPage = page.messages[0]?.id ?? 0;
        if (newest === 0 || (page.hasMore && oldestInPage > newest)) {
          // First load, or we missed more than a page while offline: start from the latest page.
          setMessages(page.messages);
          setHasMore(page.hasMore);
        } else {
          setMessages((current) => merge(current, page.messages));
        }
        setStatus('ready');
        setError(null);
      } catch (cause) {
        if (!active) return;
        setError(errorMessage(cause));
        setStatus((current) => (current === 'ready' ? current : 'error'));
      }
    };

    const join = async () => {
      joined.current = false;
      try {
        const result = await socket.timeout(10_000).emitWithAck('room:join', { roomId });
        if (!active) return;
        if (!result.ok) {
          setError(result.error);
          return;
        }
        joined.current = true;
        setMembers(result.users);
      } catch {
        // Timed out; the next reconnect tries again.
      }
    };

    // Subscribe first, then load, so nothing posted in between is missed.
    const sync = async () => {
      if (socket.connected) await join();
      if (active) await loadLatest();
    };

    const onMessage = (message: ChatMessage) => {
      if (message.roomId !== roomId) return;
      setMessages((current) => merge(current, [message]));
      const authorId = message.author?.id;
      if (authorId) setTyping((current) => current.filter((t) => t.user.id !== authorId));
    };
    const onPresence = (presence: RoomPresence) => {
      if (presence.roomId === roomId) setMembers(presence.users);
    };
    const onTyping = (payload: { roomId: string; user: UserSummary }) => {
      if (payload.roomId !== roomId || payload.user.id === myId) return;
      const entry = { user: payload.user, until: Date.now() + TYPING_VISIBLE_MS };
      setTyping((current) => [...current.filter((t) => t.user.id !== payload.user.id), entry]);
    };
    const onDisconnect = () => {
      joined.current = false;
    };

    socket.on('connect', sync);
    socket.on('disconnect', onDisconnect);
    socket.on('message:new', onMessage);
    socket.on('room:presence', onPresence);
    socket.on('room:typing', onTyping);
    void sync();

    return () => {
      active = false;
      socket.off('connect', sync);
      socket.off('disconnect', onDisconnect);
      socket.off('message:new', onMessage);
      socket.off('room:presence', onPresence);
      socket.off('room:typing', onTyping);
      if (socket.connected) socket.emit('room:leave', { roomId });
      joined.current = false;
    };
  }, [roomId, myId]);

  // Expire typing indicators.
  useEffect(() => {
    if (typing.length === 0) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setTyping((current) => {
        const next = current.filter((t) => t.until > now);
        return next.length === current.length ? current : next;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [typing.length]);

  const oldestId = messages[0]?.id;

  const loadOlder = useCallback(async () => {
    if (!oldestId || loadingOlderRef.current) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      const page = await api<MessagePage>(`/rooms/${roomId}/messages?before=${oldestId}&limit=${PAGE_SIZE}`);
      setMessages((current) => merge(current, page.messages));
      setHasMore(page.hasMore);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }, [oldestId, roomId]);

  /** Sends over the socket when joined, otherwise over HTTP, so sending works while reconnecting. */
  const send = useCallback(
    async (input: SendMessageInput): Promise<ChatMessage> => {
      const socket = getSocket();
      let message: ChatMessage;
      if (socket.connected && joined.current) {
        let result;
        try {
          result = await socket.timeout(10_000).emitWithAck('message:send', input);
        } catch {
          throw new Error('Sending timed out. Check your connection and try again.');
        }
        if (!result.ok) throw new Error(result.error);
        message = result.message;
      } else {
        message = (await api<{ message: ChatMessage }>(`/rooms/${roomId}/messages`, { method: 'POST', json: input })).message;
      }
      setMessages((current) => merge(current, [message]));
      return message;
    },
    [roomId],
  );

  const notifyTyping = useCallback(() => {
    const now = Date.now();
    if (!joined.current || now - lastTypingSent.current < TYPING_THROTTLE_MS) return;
    lastTypingSent.current = now;
    getSocket().emit('typing', { roomId });
  }, [roomId]);

  return { messages, hasMore, status, error, members, typing, loadingOlder, loadOlder, send, notifyTyping };
}
