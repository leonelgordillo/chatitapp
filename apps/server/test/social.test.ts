import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, connect, createTestApp, listen, nextEvent, registerUser, type TestUser } from './helpers';

let app: FastifyInstance;
let url: string;

beforeAll(async () => {
  app = await createTestApp();
  url = await listen(app);
});
afterAll(async () => {
  await app.close();
});

async function befriend(a: TestUser, b: TestUser) {
  expect((await as(app, a).post('/api/friends/requests', { username: b.user.username })).statusCode).toBe(200);
  const incoming = (await as(app, b).get('/api/friends')).json().incoming;
  const request = incoming.find((r: { user: { id: string } }) => r.user.id === a.user.id);
  expect((await as(app, b).post(`/api/friends/requests/${request.id}/accept`)).statusCode).toBe(204);
}

describe('friends', () => {
  it('runs the request, notify and accept flow', async () => {
    const alice = await registerUser(app);
    const bob = await registerUser(app);
    const bobSocket = await connect(url, { cookie: bob.cookie });
    try {
      const notified = nextEvent(bobSocket, 'notification:new');
      const send = await as(app, alice).post('/api/friends/requests', { username: bob.user.username.toUpperCase() });
      expect(send.json()).toEqual({ status: 'requested' });

      const notification = await notified;
      expect(notification).toMatchObject({ type: 'friend_request', actor: { id: alice.user.id } });

      const bobState = (await as(app, bob).get('/api/friends')).json();
      expect(bobState.incoming).toHaveLength(1);
      expect((await as(app, alice).get('/api/friends')).json().outgoing).toHaveLength(1);

      const accept = await as(app, bob).post(`/api/friends/requests/${bobState.incoming[0].id}/accept`);
      expect(accept.statusCode).toBe(204);

      const aliceFriends = (await as(app, alice).get('/api/friends')).json();
      expect(aliceFriends.friends.map((f: { id: string }) => f.id)).toEqual([bob.user.id]);
      expect(aliceFriends.friends[0].online).toBe(true); // Bob's socket is connected
      expect(aliceFriends.outgoing).toHaveLength(0);

      // Accepting clears Bob's request notification and tells Alice.
      expect((await as(app, bob).get('/api/notifications')).json().notifications).toHaveLength(0);
      const aliceNotes = (await as(app, alice).get('/api/notifications')).json().notifications;
      expect(aliceNotes[0]).toMatchObject({ type: 'friend_accepted', actor: { id: bob.user.id }, read: false });
    } finally {
      bobSocket.close();
    }
  });

  it("can't force someone to be your friend", async () => {
    // 2019: GET /api/acceptFriend/:anyone added both users as friends with no request.
    const mallory = await registerUser(app);
    const victim = await registerUser(app);
    const someoneElse = await registerUser(app);

    await as(app, victim).post('/api/friends/requests', { username: someoneElse.user.username });
    const victimRequest = (await as(app, victim).get('/api/friends')).json().outgoing[0];

    // Mallory can't accept a request addressed to someone else...
    expect((await as(app, mallory).post(`/api/friends/requests/${victimRequest.id}/accept`)).statusCode).toBe(404);
    // ...or one that doesn't exist.
    expect(
      (await as(app, mallory).post('/api/friends/requests/00000000-0000-4000-8000-000000000000/accept')).statusCode,
    ).toBe(404);
    expect((await as(app, victim).get('/api/friends')).json().friends).toHaveLength(0);
  });

  it('auto-accepts when both people send requests', async () => {
    const a = await registerUser(app);
    const b = await registerUser(app);
    await as(app, a).post('/api/friends/requests', { username: b.user.username });
    const res = await as(app, b).post('/api/friends/requests', { username: a.user.username });
    expect(res.json()).toEqual({ status: 'accepted' });
    expect((await as(app, a).get('/api/friends')).json().friends).toHaveLength(1);
  });

  it('rejects duplicate, self and unknown requests', async () => {
    const a = await registerUser(app);
    const b = await registerUser(app);
    await as(app, a).post('/api/friends/requests', { username: b.user.username });
    expect((await as(app, a).post('/api/friends/requests', { username: b.user.username })).statusCode).toBe(409);
    expect((await as(app, a).post('/api/friends/requests', { username: a.user.username })).statusCode).toBe(400);
    expect((await as(app, a).post('/api/friends/requests', { username: 'ghost-user' })).statusCode).toBe(404);
  });

  it('declines requests and removes friends', async () => {
    const a = await registerUser(app);
    const b = await registerUser(app);
    await as(app, a).post('/api/friends/requests', { username: b.user.username });
    const request = (await as(app, b).get('/api/friends')).json().incoming[0];
    expect((await as(app, b).delete(`/api/friends/requests/${request.id}`)).statusCode).toBe(204);
    expect((await as(app, a).get('/api/friends')).json().outgoing).toHaveLength(0);

    await befriend(a, b);
    expect((await as(app, a).delete(`/api/friends/${b.user.id}`)).statusCode).toBe(204);
    expect((await as(app, b).get('/api/friends')).json().friends).toHaveLength(0);
  });
});

describe('room invites', () => {
  it('only allows inviting friends, and grants access to private rooms', async () => {
    const host = await registerUser(app);
    const friend = await registerUser(app);
    const stranger = await registerUser(app);
    await befriend(host, friend);

    const room = (await as(app, host).post('/api/rooms', { topic: 'Invite only', kind: 'general', password: 'secret1' })).json()
      .room;

    expect((await as(app, host).post(`/api/rooms/${room.id}/invites`, { username: stranger.user.username })).statusCode).toBe(
      403,
    );
    expect((await as(app, host).post(`/api/rooms/${room.id}/invites`, { username: friend.user.username })).statusCode).toBe(
      204,
    );

    const view = (await as(app, friend).get(`/api/rooms/${room.id}`)).json().room;
    expect(view.hasAccess).toBe(true);
    const invite = (await as(app, friend).get('/api/notifications')).json().notifications[0];
    expect(invite).toMatchObject({ type: 'room_invite', room: { id: room.id, topic: 'Invite only' } });
  });

  it("respects the invitee's preference", async () => {
    // 2019 stored this preference but never checked it.
    const host = await registerUser(app);
    const friend = await registerUser(app);
    await befriend(host, friend);
    await as(app, friend).patch('/api/me', { allowInvites: false });

    const room = (await as(app, host).post('/api/rooms', { topic: 'Party', kind: 'general' })).json().room;
    const res = await as(app, host).post(`/api/rooms/${room.id}/invites`, { username: friend.user.username });
    expect(res.statusCode).toBe(403);
  });
});

describe('notifications', () => {
  it('marks all read and clears', async () => {
    const a = await registerUser(app);
    const b = await registerUser(app);
    await as(app, a).post('/api/friends/requests', { username: b.user.username });

    expect((await as(app, b).post('/api/notifications/read')).statusCode).toBe(204);
    expect((await as(app, b).get('/api/notifications')).json().notifications[0].read).toBe(true);
    expect((await as(app, b).delete('/api/notifications')).statusCode).toBe(204);
    expect((await as(app, b).get('/api/notifications')).json().notifications).toHaveLength(0);
  });
});

describe('profiles', () => {
  it('hides created rooms when the user opts out', async () => {
    const owner = await registerUser(app);
    const viewer = await registerUser(app);
    await as(app, owner).post('/api/rooms', { topic: 'Mine', kind: 'general' });

    const visible = (await as(app, viewer).get(`/api/users/${owner.user.username}`)).json();
    expect(visible.rooms).toHaveLength(1);

    await as(app, owner).patch('/api/me', { showCreatedRooms: false });
    const hidden = (await as(app, viewer).get(`/api/users/${owner.user.username}`)).json();
    expect(hidden.rooms).toBeNull();
    expect(hidden.user).not.toHaveProperty('email');
  });
});
