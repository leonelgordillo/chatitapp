import type {
  BotStream,
  BotStreamEnd,
  ChatMessage,
  MessagePage,
  MessageRemoval,
  MessageRemoved,
  RoomPresence,
  SendMessageInput,
  UserSummary,
} from '@chatit/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../lib/api';
import { getSocket } from '../lib/socket';

const PAGE_SIZE = 50;
const TYPING_VISIBLE_MS = 4000;
const TYPING_THROTTLE_MS = 2500;
/** Drop a streaming reply that stops updating (its end event was lost, e.g. in a reconnect). */
const STREAM_STALE_MS = 30_000;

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

function markRemoved(current: ChatMessage[], messageId: number, removed: MessageRemoval): ChatMessage[] {
  return current.map((message) =>
    message.id === messageId ? { ...message, body: '', attachment: null, youtubeId: null, removed } : message,
  );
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
  /** AI characters' replies while they're being written. */
  const [streams, setStreams] = useState<(BotStream & { at: number })[]>([]);

  const joined = useRef(false);
  /** Bumped on every successful join (and reset on disconnect), so room features can resync. */
  const [joinCount, setJoinCount] = useState(0);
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
        setJoinCount((count) => count + 1);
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
    const onRemoved = (event: MessageRemoved) => {
      if (event.roomId === roomId) setMessages((current) => markRemoved(current, event.messageId, event.removed));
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
      setJoinCount(0);
      setStreams([]);
    };
    const onBotStream = (stream: BotStream) => {
      if (stream.roomId !== roomId) return;
      const entry = { ...stream, at: Date.now() };
      setStreams((current) => [...current.filter((s) => s.streamId !== stream.streamId), entry]);
    };
    const onBotStreamEnd = (end: BotStreamEnd) => {
      if (end.roomId !== roomId) return;
      setStreams((current) => current.filter((s) => s.streamId !== end.streamId));
    };

    socket.on('connect', sync);
    socket.on('disconnect', onDisconnect);
    socket.on('message:new', onMessage);
    socket.on('message:removed', onRemoved);
    socket.on('room:presence', onPresence);
    socket.on('room:typing', onTyping);
    socket.on('bot:stream', onBotStream);
    socket.on('bot:stream:end', onBotStreamEnd);
    void sync();

    return () => {
      active = false;
      socket.off('connect', sync);
      socket.off('disconnect', onDisconnect);
      socket.off('message:new', onMessage);
      socket.off('message:removed', onRemoved);
      socket.off('room:presence', onPresence);
      socket.off('room:typing', onTyping);
      socket.off('bot:stream', onBotStream);
      socket.off('bot:stream:end', onBotStreamEnd);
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

  // Drop streams that stopped updating.
  useEffect(() => {
    if (streams.length === 0) return;
    const timer = setInterval(() => {
      const cutoff = Date.now() - STREAM_STALE_MS;
      setStreams((current) => {
        const next = current.filter((s) => s.at > cutoff);
        return next.length === current.length ? current : next;
      });
    }, 5000);
    return () => clearInterval(timer);
  }, [streams.length]);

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

  /** Deletes a message (your own, or any message in a room you own). */
  const deleteMessage = useCallback(async (message: ChatMessage, by: MessageRemoval['by']) => {
    await api<void>(`/messages/${message.id}`, { method: 'DELETE' });
    setMessages((current) => markRemoved(current, message.id, { by, reason: null }));
  }, []);

  const reportMessage = useCallback(async (message: ChatMessage, reason: string) => {
    await api<void>(`/messages/${message.id}/report`, { method: 'POST', json: reason ? { reason } : {} });
  }, []);

  return {
    messages,
    hasMore,
    status,
    error,
    members,
    typing,
    streams,
    loadingOlder,
    loadOlder,
    send,
    notifyTyping,
    deleteMessage,
    reportMessage,
    joinCount,
  };
}
