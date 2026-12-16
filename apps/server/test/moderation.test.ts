import type { ChatMessage, MessageRemoved, RoomSummary } from '@chatit/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MODEL } from '../src/ai/prompt';
import { aiUsage, moderationEvents, users } from '../src/db/schema';
import type { ImageFrame, ImageVerdict, ModerationClassifier, Review, RoomBatch, Violation } from '../src/moderation/classifier';
import {
  as,
  connect,
  createTestApp,
  expectNoEvent,
  listen,
  multipart,
  nextEvent,
  registerUser,
  TINY_PNG,
  uniqueName,
  type ClientSocket,
  type TestUser,
} from './helpers';

const rot13 = (text: string) =>
  text.replace(/[a-z]/gi, (c) => {
    const base = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
  });
const SLUR = rot13('snttbg');

const usage = [{ model: MODEL, inputTokens: 1000, outputTokens: 50, cacheReadTokens: 0, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0 }];

/** Stands in for Claude: flags any message containing "VIOLATE", and returns a set verdict for images. */
class FakeModeration implements ModerationClassifier {
  textCalls: RoomBatch[][] = [];
  imageCalls: ImageFrame[][] = [];
  imageVerdict: ImageVerdict | null = { allowed: true, category: 'none', reason: 'Looks fine' };

  async reviewText(batches: RoomBatch[]): Promise<Review<Violation[]>> {
    this.textCalls.push(batches);
    const violations = batches
      .flatMap((batch) => batch.items)
      .filter((item) => item.text.includes('VIOLATE'))
      .map((item) => ({ id: item.id, category: 'harassment' as const, reason: 'Insulting another member' }));
    return { result: violations, stopReason: 'end_turn', model: MODEL, attempts: usage };
  }

  async reviewImage(frames: ImageFrame[]): Promise<Review<ImageVerdict>> {
    this.imageCalls.push(frames);
    const verdict = this.imageVerdict;
    return { result: verdict, stopReason: verdict ? 'end_turn' : 'refusal', model: MODEL, attempts: usage };
  }
}

let app: FastifyInstance;
let url: string;
let fake: FakeModeration;
let owner: TestUser;
let room: RoomSummary;
const sockets: ClientSocket[] = [];

beforeAll(async () => {
  fake = new FakeModeration();
  app = await createTestApp(
    { moderation: { ai: true, dailyBudgetUsd: 2 } },
    { moderationClassifier: fake, moderation: { batchDelayMs: 20, reportDelayMs: 5 } },
  );
  url = await listen(app);
  owner = await registerUser(app);
  room = await createRoom(app, owner);
});
afterEach(() => {
  while (sockets.length) sockets.pop()?.close();
  fake.imageVerdict = { allowed: true, category: 'none', reason: 'Looks fine' };
});
afterAll(async () => {
  await app.close();
});

async function createRoom(target: FastifyInstance, who: TestUser, topic = 'Hangout') {
  const res = await as(target, who).post('/api/rooms', { topic, kind: 'general' });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().room as RoomSummary;
}

async function joined(who: TestUser, roomId = room.id) {
  const socket = await connect(url, { cookie: who.cookie });
  sockets.push(socket);
  expect((await socket.timeout(3000).emitWithAck('room:join', { roomId })).ok).toBe(true);
  return socket;
}

const say = (who: TestUser, body: string, roomId = room.id) =>
  as(app, who).post(`/api/rooms/${roomId}/messages`, { kind: 'text', body });

async function history(roomId = room.id) {
  return (await as(app, owner).get(`/api/rooms/${roomId}/messages`)).json().messages as ChatMessage[];
}

function upload(who: TestUser) {
  const body = multipart('photo.png', TINY_PNG, 'image/png');
  return app.inject({ method: 'POST', url: '/api/uploads', payload: body.payload, headers: { ...body.headers, cookie: who.cookie } });
}

describe('word filter', () => {
  it('masks vulgar words before saving', async () => {
    const res = await say(owner, 'well that was some bullshit');
    expect(res.statusCode).toBe(201);
    expect(res.json().message.body).toBe('well that was some b*******');
    expect((await history()).at(-1)?.body).toBe('well that was some b*******');
  });

  it('refuses messages with slurs and records a strike', async () => {
    const carol = await registerUser(app);
    const res = await say(carol, `you are a ${SLUR}`);
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toContain('slur');
    const strikes = await app.ctx.db.select().from(moderationEvents).where(eq(moderationEvents.userId, carol.user.id));
    expect(strikes).toMatchObject([{ source: 'filter', action: 'blocked' }]);
  });

  it('refuses usernames and room topics with slurs', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: `the${SLUR}`, email: `${uniqueName('x')}@example.com`, password: 'password123', confirmAge: true },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("That username isn't allowed");
    expect((await as(app, owner).post('/api/rooms', { topic: `${SLUR} club`, kind: 'general' })).statusCode).toBe(400);
  });

  it('mutes people after three strikes', async () => {
    const dave = await registerUser(app);
    const socket = await connect(url, { cookie: dave.cookie });
    sockets.push(socket);
    const notice = nextEvent(socket, 'moderation:notice', ({ message }) => message.includes('muted'));
    for (let i = 0; i < 3; i++) expect((await say(dave, `${SLUR} ${i}`)).statusCode).toBe(422);
    expect((await notice).message).toBe("You're muted for 15 minutes after repeated rule violations");

    const res = await say(dave, 'hello again');
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe("You're muted for 15 minutes after repeated rule violations");
    const [row] = await app.ctx.db.select({ mutedUntil: users.mutedUntil }).from(users).where(eq(users.id, dave.user.id));
    expect(row?.mutedUntil?.getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
  });
});

describe('AI review', () => {
  it('removes clear violations for everyone and tells the author why', async () => {
    const erin = await registerUser(app);
    const watcher = await joined(owner);
    const author = await connect(url, { cookie: erin.cookie });
    sockets.push(author);

    const removed = nextEvent(watcher, 'message:removed', (e: MessageRemoved) => e.roomId === room.id);
    const notice = nextEvent(author, 'moderation:notice');
    const res = await say(erin, 'you are worthless VIOLATE');
    expect(res.statusCode).toBe(201);
    const { id } = res.json().message as ChatMessage;

    expect(await removed).toEqual({
      roomId: room.id,
      messageId: id,
      removed: { by: 'moderation', reason: 'Insulting another member' },
    });
    expect((await notice).message).toBe('Your message was removed: Insulting another member');
    const saved = (await history()).find((m) => m.id === id);
    expect(saved).toMatchObject({ body: '', removed: { by: 'moderation', reason: 'Insulting another member' } });

    const spent = await app.ctx.db.select().from(aiUsage).where(eq(aiUsage.purpose, 'moderation'));
    expect(spent.length).toBeGreaterThan(0);
    expect(spent[0]).toMatchObject({ outcome: 'reviewed', costMicros: 5000 });
  });

  it('leaves ordinary messages up, and shows the reviewer earlier lines for context', async () => {
    const quiet = await createRoom(app, owner, 'Quiet room');
    const watcher = await joined(owner, quiet.id);
    expect((await say(owner, 'first message', quiet.id)).statusCode).toBe(201);
    await new Promise((resolve) => setTimeout(resolve, 80));
    const calls = fake.textCalls.length;
    expect((await say(owner, 'second message', quiet.id)).statusCode).toBe(201);
    await expectNoEvent(watcher, 'message:removed', 200);
    const batch = fake.textCalls.slice(calls).flat().find((b) => b.topic === 'Quiet room');
    expect(batch?.context).toEqual([{ author: owner.user.username, text: 'first message' }]);
    expect(batch?.items.map((item) => item.text)).toEqual(['second message']);
  });
});

describe('images', () => {
  it('checks images before storing them', async () => {
    const before = fake.imageCalls.length;
    const res = await upload(owner);
    expect(res.statusCode, res.body).toBe(201);
    expect(fake.imageCalls.length).toBe(before + 1);
  });

  it('rejects images Claude says can\'t be posted', async () => {
    const frank = await registerUser(app);
    fake.imageVerdict = { allowed: false, category: 'gore', reason: 'Graphic injury' };
    const res = await upload(frank);
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe("That image can't be posted: it looks like it contains graphic content");
    const [event] = await app.ctx.db.select().from(moderationEvents).where(eq(moderationEvents.userId, frank.user.id));
    expect(event).toMatchObject({ source: 'ai', action: 'blocked', category: 'gore' });
  });

  it('rejects images every model declines to look at', async () => {
    fake.imageVerdict = null;
    expect((await upload(owner)).statusCode).toBe(422);
  });
});

describe('deleting messages', () => {
  it('lets authors delete their own messages', async () => {
    const watcher = await joined(owner);
    const gina = await registerUser(app);
    const { id } = (await say(gina, 'oops, wrong room')).json().message as ChatMessage;
    const removed = nextEvent(watcher, 'message:removed', (e: MessageRemoved) => e.messageId === id);
    expect((await as(app, gina).delete(`/api/messages/${id}`)).statusCode).toBe(204);
    expect((await removed).removed).toEqual({ by: 'author', reason: null });
  });

  it('lets room owners delete anyone\'s messages, but nobody else', async () => {
    const hank = await registerUser(app);
    const ivy = await registerUser(app);
    const { id } = (await say(hank, 'hello')).json().message as ChatMessage;
    expect((await as(app, ivy).delete(`/api/messages/${id}`)).statusCode).toBe(403);
    expect((await as(app, owner).delete(`/api/messages/${id}`)).statusCode).toBe(204);
    expect((await history()).find((m) => m.id === id)?.removed).toEqual({ by: 'owner', reason: null });
    // Owner removals are logged but aren't strikes.
    const events = await app.ctx.db.select().from(moderationEvents).where(eq(moderationEvents.userId, hank.user.id));
    expect(events).toMatchObject([{ source: 'owner', action: 'removed' }]);
  });

  it('deletes the file of a removed image', async () => {
    const jack = await registerUser(app);
    const uploaded = (await upload(jack)).json();
    const { id } = (await as(app, jack).post(`/api/rooms/${room.id}/messages`, { kind: 'attachment', uploadId: uploaded.id })).json()
      .message as ChatMessage;
    expect((await app.inject({ method: 'GET', url: uploaded.url })).statusCode).toBe(200);
    expect((await as(app, jack).delete(`/api/messages/${id}`)).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: uploaded.url })).statusCode).toBe(404);
  });
});

describe('reports', () => {
  it('sends reported messages for review, flagged as reported', async () => {
    const kim = await registerUser(app);
    const { id } = (await say(kim, 'a perfectly normal message')).json().message as ChatMessage;
    await new Promise((resolve) => setTimeout(resolve, 80));
    const calls = fake.textCalls.length;
    expect((await as(app, owner).post(`/api/messages/${id}/report`, { reason: 'rude' })).statusCode).toBe(204);
    await new Promise((resolve) => setTimeout(resolve, 80));
    const item = fake.textCalls.slice(calls).flat().flatMap((b) => b.items).find((i) => i.id === id);
    expect(item?.reported).toBe(true);
    // Reporting twice is fine but counts once.
    expect((await as(app, owner).post(`/api/messages/${id}/report`, {})).statusCode).toBe(204);
    const reports = await app.ctx.db
      .select()
      .from(moderationEvents)
      .where(and(eq(moderationEvents.messageId, id), eq(moderationEvents.action, 'reported')));
    expect(reports).toHaveLength(1);
  });

  it('removes a message after three people report it', async () => {
    const leo = await registerUser(app);
    const reporters = [owner, await registerUser(app), await registerUser(app)];
    const { id } = (await say(leo, 'something people dislike')).json().message as ChatMessage;
    for (const reporter of reporters) {
      expect((await as(app, reporter).post(`/api/messages/${id}/report`, {})).statusCode).toBe(204);
    }
    expect((await history()).find((m) => m.id === id)?.removed).toEqual({
      by: 'moderation',
      reason: 'Reported by several people in the room',
    });
  });

  it("doesn't let people report their own messages or messages they can't see", async () => {
    const mia = await registerUser(app);
    const { id } = (await say(mia, 'mine')).json().message as ChatMessage;
    expect((await as(app, mia).post(`/api/messages/${id}/report`, {})).statusCode).toBe(400);
    expect((await as(app, mia).post('/api/messages/999999/report', {})).statusCode).toBe(404);
  });
});

describe('moderation budget', () => {
  it("stops AI checks once the day's budget is spent", async () => {
    const { moderation } = app.ctx.config;
    const budget = moderation.dailyBudgetUsd;
    moderation.dailyBudgetUsd = 0;
    try {
      const texts = fake.textCalls.length;
      const images = fake.imageCalls.length;
      expect((await say(owner, 'VIOLATE but nobody checks')).statusCode).toBe(201);
      expect((await upload(owner)).statusCode).toBe(201);
      await new Promise((resolve) => setTimeout(resolve, 80));
      expect(fake.textCalls.length).toBe(texts);
      expect(fake.imageCalls.length).toBe(images);
    } finally {
      moderation.dailyBudgetUsd = budget;
    }
  });
});
