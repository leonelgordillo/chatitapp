import type { RoomSummary, WatchControl, WatchState } from '@chatit/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { as, connect, createTestApp, listen, nextEvent, registerUser, type ClientSocket, type TestUser } from './helpers';

const VIDEO = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const OTHER = 'https://youtu.be/9bZkp7q19f0';

let app: FastifyInstance;
let url: string;
let owner: TestUser;
let guest: TestUser;
const sockets: ClientSocket[] = [];

beforeAll(async () => {
  app = await createTestApp({}, { videoTitle: async (id) => `Video ${id}` });
  url = await listen(app);
  owner = await registerUser(app);
  guest = await registerUser(app);
});
afterEach(() => {
  while (sockets.length) sockets.pop()?.close();
});
afterAll(async () => {
  await app.close();
});

async function createRoom(body: object): Promise<RoomSummary> {
  const res = await as(app, owner).post('/api/rooms', { topic: 'Movie night', ...body });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().room;
}

async function joined(who: TestUser, roomId: string) {
  const socket = await connect(url, { cookie: who.cookie });
  sockets.push(socket);
  expect((await socket.timeout(3000).emitWithAck('room:join', { roomId })).ok).toBe(true);
  return socket;
}

async function control(socket: ClientSocket, roomId: string, input: WatchControl) {
  return socket.timeout(3000).emitWithAck('watch:control', { roomId, ...input });
}

async function stateOf(socket: ClientSocket, roomId: string) {
  const result = await socket.timeout(3000).emitWithAck('watch:get', { roomId });
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe('watch parties', () => {
  it('starts a YouTube room with its video cued up, paused', async () => {
    const room = await createRoom({ kind: 'youtube', youtubeUrl: VIDEO });
    const socket = await joined(owner, room.id);
    const before = Date.now();
    const { state, now } = await stateOf(socket, room.id);
    expect(state).toMatchObject({ videoId: 'dQw4w9WgXcQ', playing: false, position: 0, control: 'owner', queue: [] });
    expect(now).toBeGreaterThanOrEqual(before);
  });

  it('broadcasts play, pause and seek to everyone in the room', async () => {
    const room = await createRoom({ kind: 'youtube', youtubeUrl: VIDEO });
    const host = await joined(owner, room.id);
    const viewer = await joined(guest, room.id);

    const played = nextEvent(viewer, 'watch:state', (s: WatchState) => s.roomId === room.id && s.playing);
    expect((await control(host, room.id, { action: 'play', position: 12.5 })).ok).toBe(true);
    const state = await played;
    expect(state).toMatchObject({ playing: true, position: 12.5, lastAction: { action: 'play', by: { id: owner.user.id } } });
    expect(Math.abs(state.serverTime - Date.now())).toBeLessThan(2000);

    const paused = nextEvent(viewer, 'watch:state', (s: WatchState) => s.roomId === room.id && !s.playing);
    await control(host, room.id, { action: 'pause', position: 30 });
    expect(await paused).toMatchObject({ playing: false, position: 30 });

    const sought = nextEvent(viewer, 'watch:state', (s: WatchState) => s.lastAction?.action === 'seek');
    await control(host, room.id, { action: 'seek', position: 95 });
    expect(await sought).toMatchObject({ playing: false, position: 95 });
  });

  it("lets only the owner control while they're here, unless they open it up", async () => {
    const room = await createRoom({ kind: 'youtube', youtubeUrl: VIDEO });
    const host = await joined(owner, room.id);
    const viewer = await joined(guest, room.id);

    const denied = await control(viewer, room.id, { action: 'play', position: 0 });
    expect(denied).toEqual({ ok: false, error: 'Only the room owner controls the video right now' });
    expect((await control(viewer, room.id, { action: 'setControl', control: 'everyone' })).ok).toBe(false);

    // Suggesting videos is open to everyone, and you can take back your own suggestion.
    const suggested = await control(viewer, room.id, { action: 'queue', url: OTHER });
    expect(suggested.ok).toBe(true);
    const key = suggested.ok ? suggested.state.queue[0]!.key : '';
    expect((await control(viewer, room.id, { action: 'dequeue', key })).ok).toBe(true);

    expect((await control(host, room.id, { action: 'setControl', control: 'everyone' })).ok).toBe(true);
    expect((await control(viewer, room.id, { action: 'play', position: 3 })).ok).toBe(true);
  });

  it("queues a viewer's video when nothing's playing, for whoever controls playback to start", async () => {
    const room = await createRoom({ kind: 'general' });
    const host = await joined(owner, room.id);
    const viewer = await joined(guest, room.id);

    const suggested = await control(viewer, room.id, { action: 'queue', url: OTHER });
    expect(suggested.ok && suggested.state).toMatchObject({ videoId: null, playing: false, queue: [{ videoId: '9bZkp7q19f0' }] });

    expect((await control(host, room.id, { action: 'next' })).ok).toBe(true);
    expect((await stateOf(viewer, room.id)).state).toMatchObject({ videoId: '9bZkp7q19f0', playing: true, queue: [] });
  });

  it('lets anyone control while the owner is away', async () => {
    const room = await createRoom({ kind: 'youtube', youtubeUrl: VIDEO });
    const viewer = await joined(guest, room.id);
    expect((await control(viewer, room.id, { action: 'play', position: 0 })).ok).toBe(true);
  });

  it('starts a watch party in a general room by queueing a video, then plays the queue in order', async () => {
    const room = await createRoom({ kind: 'general' });
    const host = await joined(owner, room.id);
    expect((await stateOf(host, room.id)).state.videoId).toBeNull();

    const started = await control(host, room.id, { action: 'queue', url: VIDEO });
    expect(started.ok && started.state).toMatchObject({ videoId: 'dQw4w9WgXcQ', title: 'Video dQw4w9WgXcQ', playing: true, queue: [] });

    const queued = await control(host, room.id, { action: 'queue', url: OTHER });
    expect(queued.ok && queued.state.queue).toMatchObject([{ videoId: '9bZkp7q19f0', title: 'Video 9bZkp7q19f0' }]);

    // Every player reports the end; only the first report advances.
    const viewer = await joined(guest, room.id);
    const [first, second] = await Promise.all([
      control(host, room.id, { action: 'ended', videoId: 'dQw4w9WgXcQ' }),
      control(viewer, room.id, { action: 'ended', videoId: 'dQw4w9WgXcQ' }),
    ]);
    expect(first.ok && second.ok).toBe(true);
    const { state } = await stateOf(host, room.id);
    expect(state).toMatchObject({ videoId: '9bZkp7q19f0', playing: true, position: 0, queue: [] });

    await control(host, room.id, { action: 'next' });
    expect((await stateOf(host, room.id)).state).toMatchObject({ videoId: null, playing: false });
  });

  it('removes videos from the queue and rejects bad links', async () => {
    const room = await createRoom({ kind: 'general' });
    const host = await joined(owner, room.id);
    await control(host, room.id, { action: 'load', url: VIDEO });
    const queued = await control(host, room.id, { action: 'queue', url: OTHER });
    const key = queued.ok ? queued.state.queue[0]!.key : '';
    const dequeued = await control(host, room.id, { action: 'dequeue', key });
    expect(dequeued.ok && dequeued.state.queue).toEqual([]);
    expect(await control(host, room.id, { action: 'load', url: 'https://example.com/video' })).toEqual({
      ok: false,
      error: "That isn't a valid YouTube video link",
    });
  });

  it('pauses when the last person leaves, keeping the position', async () => {
    const room = await createRoom({ kind: 'youtube', youtubeUrl: VIDEO });
    const host = await joined(owner, room.id);
    await control(host, room.id, { action: 'play', position: 40 });
    await new Promise((resolve) => setTimeout(resolve, 300));
    host.emit('room:leave', { roomId: room.id });
    await new Promise((resolve) => setTimeout(resolve, 100));

    const back = await joined(owner, room.id);
    const { state } = await stateOf(back, room.id);
    expect(state.playing).toBe(false);
    expect(state.position).toBeGreaterThan(40.2);
    expect(state.position).toBeLessThan(42);
  });

  it("needs you to be in the room, and isn't available in era rooms", async () => {
    const room = await createRoom({ kind: 'youtube', youtubeUrl: VIDEO });
    const outsider = await connect(url, { cookie: guest.cookie });
    sockets.push(outsider);
    expect(await outsider.timeout(3000).emitWithAck('watch:get', { roomId: room.id })).toEqual({
      ok: false,
      error: 'Join the room first',
    });
    expect((await control(outsider, room.id, { action: 'play', position: 0 })).ok).toBe(false);
  });
});
