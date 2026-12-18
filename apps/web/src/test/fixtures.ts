import type { BotCharacter, ChatMessage, ErasResponse, Me, RoomSummary, UserSummary } from '@chatit/shared';
import { vi } from 'vitest';

export const me: Me = {
  id: 'u-me',
  username: 'leo',
  avatarUrl: null,
  isBot: false,
  email: 'leo@example.test',
  allowInvites: true,
  showCreatedRooms: true,
  hasPassword: true,
  googleConnected: false,
  createdAt: '2026-01-01T00:00:00.000Z',
};

export const alice: UserSummary = { id: 'u-alice', username: 'alice', avatarUrl: null, isBot: false };

export const roxy: BotCharacter = {
  id: 'u-roxy',
  username: 'Roxy_85',
  avatarUrl: null,
  isBot: true,
  name: 'Roxy',
  tagline: 'Record store clerk and MTV addict, 19',
};
export const chad: BotCharacter = {
  id: 'u-chad',
  username: 'Chad_85',
  avatarUrl: null,
  isBot: true,
  name: 'Chad',
  tagline: 'Yuppie stockbroker, 29',
};

export const lofiRoom: RoomSummary = {
  id: 'RoomAAAAAA',
  topic: 'Late night lo-fi',
  kind: 'youtube',
  youtubeId: 'dQw4w9WgXcQ',
  era: null,
  isPrivate: false,
  owner: alice,
  createdAt: '2026-12-01T20:00:00.000Z',
  online: 2,
  hasAccess: true,
};

export const lockedRoom: RoomSummary = {
  id: 'RoomBBBBBB',
  topic: 'Secret plans',
  kind: 'general',
  youtubeId: null,
  era: null,
  isPrivate: true,
  owner: alice,
  createdAt: '2026-12-02T20:00:00.000Z',
  online: 0,
  hasAccess: false,
};

export const mallRoom: RoomSummary = {
  id: 'RoomCCCCCC',
  topic: 'Mall hangout',
  kind: 'era',
  youtubeId: null,
  era: { id: '1980s', label: 'The Eighties', year: 1985, cast: [roxy, chad], lesson: null },
  isPrivate: false,
  owner: alice,
  createdAt: '2026-12-03T20:00:00.000Z',
  online: 1,
  hasAccess: true,
};

/** Lesson rooms' present-day guide. */
export const guide: BotCharacter = {
  id: 'u-guide',
  username: 'Guide',
  avatarUrl: null,
  isBot: true,
  name: 'Guide',
  tagline: 'Present-day history guide',
};

export const lessonRoom: RoomSummary = {
  ...mallRoom,
  id: 'RoomDDDDDD',
  topic: 'History class',
  era: {
    id: '1980s',
    label: 'The Eighties',
    year: 1985,
    cast: [roxy, chad],
    lesson: {
      guide,
      topics: [
        { id: 'steel', title: 'Steel towns' },
        { id: 'aids', title: 'AIDS' },
      ],
      round: null,
    },
  },
};

export const eras: ErasResponse = {
  enabled: true,
  eras: [
    {
      id: '1980s',
      label: 'The Eighties',
      year: 1985,
      blurb: 'Late July 1985. Back to the Future just opened.',
      characters: [
        { id: 'roxy', name: 'Roxy', username: 'Roxy_85', tagline: roxy.tagline },
        { id: 'trevor', name: 'Trevor', username: 'Trevor_85', tagline: 'Skater and arcade rat, 20' },
        { id: 'chad', name: 'Chad', username: 'Chad_85', tagline: chad.tagline },
        { id: 'linda', name: 'Linda', username: 'Linda_85', tagline: 'Aerobics instructor and minivan mom, 34' },
      ],
    },
    {
      id: '1950s',
      label: 'The Fifties',
      year: 1956,
      blurb: 'July 1956. Elvis is shaking up the radio.',
      characters: [
        { id: 'dottie', name: 'Dottie', username: 'Dottie_56', tagline: 'Soda fountain waitress, 20' },
        { id: 'rusty', name: 'Rusty', username: 'Rusty_56', tagline: 'Mechanic and hot-rodder, 19' },
      ],
    },
  ],
};

let nextId = 100;
export function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: nextId++,
    roomId: lofiRoom.id,
    kind: 'text',
    body: 'hello',
    author: alice,
    attachment: null,
    youtubeId: null,
    removed: null,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

type Handler = (init: RequestInit | undefined) => [status: number, body?: unknown];

/** Replaces fetch with a table of `METHOD /path` handlers (query strings ignored). */
export function mockApi(routes: Record<string, Handler>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const key = `${init?.method ?? 'GET'} ${url.split('?')[0]}`;
    const handler = routes[key];
    const [status, body] = handler ? handler(init) : [404, { error: `No mock for ${key}` }];
    if (status === 204) return new Response(null, { status });
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** Minimal stand-in for the Socket.io client: records emits and lets tests push server events. */
export class FakeSocket {
  connected = false;
  private handlers = new Map<string, Set<(...args: unknown[]) => void>>();
  emit = vi.fn();
  ack = vi.fn(async (_event: string, _payload: unknown): Promise<unknown> => ({ ok: true }));

  on(event: string, handler: (...args: unknown[]) => void) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)?.add(handler);
    return this;
  }
  off(event: string, handler: (...args: unknown[]) => void) {
    this.handlers.get(event)?.delete(handler);
    return this;
  }
  connect() {
    this.connected = true;
    this.fire('connect');
    return this;
  }
  disconnect() {
    this.connected = false;
    return this;
  }
  timeout() {
    return { emitWithAck: (event: string, payload: unknown) => this.ack(event, payload) };
  }
  /** Simulates an event pushed by the server. */
  fire(event: string, ...args: unknown[]) {
    for (const handler of [...(this.handlers.get(event) ?? [])]) handler(...args);
  }
}
