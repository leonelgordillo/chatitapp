import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  as,
  connect,
  createTestApp,
  expectNoEvent,
  listen,
  nextEvent,
  registerUser,
  type ClientSocket,
  type TestUser,
} from './helpers';

let app: FastifyInstance;
let url: string;
let alice: TestUser;
let bob: TestUser;
const sockets: ClientSocket[] = [];

beforeAll(async () => {
  app = await createTestApp();
  url = await listen(app);
  alice = await registerUser(app);
  bob = await registerUser(app);
});
afterEach(() => {
  while (sockets.length) sockets.pop()?.close();
});
afterAll(async () => {
  await app.close();
});

async function socketFor(user: TestUser) {
  const socket = await connect(url, { cookie: user.cookie });
  sockets.push(socket);
  return socket;
}

async function createRoom(who: TestUser, body: Record<string, unknown> = {}) {
  const res = await as(app, who).post('/api/rooms', { topic: 'Realtime', kind: 'general', ...body });
  return res.json().room.id as string;
}

describe('socket authentication', () => {
  it('rejects connections without a session', async () => {
    await expect(connect(url)).rejects.toThrow('unauthorized');
  });

  it('rejects cross-site WebSocket connections even with a valid cookie', async () => {
    await expect(connect(url, { cookie: alice.cookie, origin: 'https://evil.example' })).rejects.toThrow();
  });
});

describe('rooms over sockets', () => {
  it('delivers messages to everyone in the room with the server-assigned author', async () => {
    const roomId = await createRoom(alice);
    const a = await socketFor(alice);
    const b = await socketFor(bob);

    expect(await b.emitWithAck('room:join', { roomId })).toMatchObject({ ok: true });
    const joined = nextEvent(b, 'room:presence', (p) => p.joined?.id === alice.user.id);
    const ackA = await a.emitWithAck('room:join', { roomId });
    expect(ackA.ok && ackA.users.map((u) => u.username).sort()).toEqual(
      [alice.user.username, bob.user.username].sort(),
    );
    await joined;

    const received = nextEvent(b, 'message:new');
    // Extra fields such as a forged author are stripped by validation.
    const sent = await a.emitWithAck('message:send', {
      kind: 'text',
      roomId,
      body: 'hello bob',
      author: bob.user,
    } as never);
    expect(sent.ok).toBe(true);

    const message = await received;
    expect(message).toMatchObject({ body: 'hello bob', roomId, kind: 'text' });
    expect(message.author?.id).toBe(alice.user.id);
  });

  it('only lets sockets that joined a room post to it', async () => {
    const roomId = await createRoom(alice);
    const a = await socketFor(alice);
    const result = await a.emitWithAck('message:send', { kind: 'text', roomId, body: 'sneaky' });
    expect(result).toEqual({ ok: false, error: 'Join the room first' });
  });

  it('refuses to join a password-protected room without access', async () => {
    const roomId = await createRoom(alice, { password: 'letmein' });
    const b = await socketFor(bob);
    const result = await b.emitWithAck('room:join', { roomId });
    expect(result).toEqual({ ok: false, error: 'This room is password-protected' });

    // Messages in that room must not reach Bob.
    const a = await socketFor(alice);
    await a.emitWithAck('room:join', { roomId });
    const leak = expectNoEvent(b, 'message:new');
    await a.emitWithAck('message:send', { kind: 'text', roomId, body: 'members only' });
    await leak;
  });

  it('rejects malformed payloads with an error instead of crashing', async () => {
    const a = await socketFor(alice);
    expect((await a.emitWithAck('room:join', { roomId: '../../etc' })).ok).toBe(false);
    expect((await a.emitWithAck('message:send', { kind: 'nope' } as never)).ok).toBe(false);
  });

  it('announces when someone leaves', async () => {
    const roomId = await createRoom(alice);
    const a = await socketFor(alice);
    const b = await socketFor(bob);
    await a.emitWithAck('room:join', { roomId });
    await b.emitWithAck('room:join', { roomId });

    const left = nextEvent(a, 'room:presence', (p) => p.left?.id === bob.user.id);
    b.close();
    const presence = await left;
    expect(presence.users.map((u) => u.id)).toEqual([alice.user.id]);
  });

  it('counts a user with two tabs once and keeps them present until both leave', async () => {
    const roomId = await createRoom(alice);
    const watcher = await socketFor(bob);
    await watcher.emitWithAck('room:join', { roomId });

    const tab1 = await socketFor(alice);
    const tab2 = await socketFor(alice);
    await tab1.emitWithAck('room:join', { roomId });
    const second = await tab2.emitWithAck('room:join', { roomId });
    expect(second.ok && second.users.filter((u) => u.id === alice.user.id)).toHaveLength(1);

    const noLeave = expectNoEvent(watcher, 'room:presence');
    tab1.close();
    await noLeave;

    const left = nextEvent(watcher, 'room:presence', (p) => p.left?.id === alice.user.id);
    tab2.close();
    await left;
  });

  it('rate-limits message floods', async () => {
    const roomId = await createRoom(alice);
    const a = await socketFor(alice);
    await a.emitWithAck('room:join', { roomId });
    const results = await Promise.all(
      Array.from({ length: 15 }, (_, i) => a.emitWithAck('message:send', { kind: 'text', roomId, body: `spam ${i}` })),
    );
    expect(results.filter((r) => !r.ok).length).toBeGreaterThan(0);
  });

  it('does not leave a ghost user when a leave arrives while the join is still pending', async () => {
    const roomId = await createRoom(alice);
    const a = await socketFor(alice);
    const b = await socketFor(bob);

    // Fire-and-forget join followed at once by a leave, as when someone clicks
    // into a room and straight back out.
    a.emit('room:join', { roomId }, () => {});
    a.emit('room:leave', { roomId });

    // A round trip on the same socket: its ack is sent after the join and leave finish.
    await a.emitWithAck('room:join', { roomId: 'xxxxxxxxxx' });
    const ack = await b.emitWithAck('room:join', { roomId });
    expect(ack.ok && ack.users.map((u) => u.id)).toEqual([bob.user.id]);
  });

  it('does not leave a ghost user when the socket disconnects mid-join', async () => {
    const roomId = await createRoom(alice);
    const a = await socketFor(alice);
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    // PGlite runs one query at a time, so holding a transaction open parks the
    // join's access check until the socket has gone.
    let release!: () => void;
    let markHeld!: () => void;
    const held = new Promise<void>((resolve) => (markHeld = resolve));
    const transaction = app.ctx.db.transaction(async () => {
      markHeld();
      await new Promise<void>((resolve) => (release = resolve));
    });
    await held;

    a.emit('room:join', { roomId }, () => {});
    await sleep(50);
    a.disconnect();
    await sleep(100);
    release();
    await transaction;
    await sleep(50);

    const b = await socketFor(bob);
    const ack = await b.emitWithAck('room:join', { roomId });
    expect(ack.ok && ack.users.map((u) => u.id)).toEqual([bob.user.id]);
  });
});
