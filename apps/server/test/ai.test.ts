import type { BotStream, BotStreamEnd, ChatMessage, ErasResponse, RoomSummary } from '@chatit/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { GenerateOptions, GenerateResult, ReplyGenerator } from '../src/ai/claude';
import type { DirectorOptions } from '../src/ai/director';
import { FALLBACK_BETA, MODEL, type ReplyParams } from '../src/ai/prompt';
import { aiUsage, messages } from '../src/db/schema';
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

interface Script {
  chunks: string[];
  stopReason?: string;
}

/** Stands in for Claude: streams scripted text and reports fixed token usage ($0.006 a reply). */
class FakeClaude implements ReplyGenerator {
  calls: ReplyParams[] = [];
  script: (params: ReplyParams) => Script = () => ({ chunks: ['Like, ', 'totally ', 'tubular!'] });

  async generate(params: ReplyParams, { signal, onText }: GenerateOptions): Promise<GenerateResult> {
    this.calls.push(params);
    const { chunks, stopReason = 'end_turn' } = this.script(params);
    for (const chunk of chunks) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (signal.aborted) throw new Error('aborted');
      onText(chunk);
    }
    return {
      text: stopReason === 'end_turn' ? chunks.join('') : '',
      stopReason,
      model: MODEL,
      attempts: [
        { model: MODEL, inputTokens: 1000, outputTokens: 100, cacheReadTokens: 0, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0 },
      ],
    };
  }
}

const fast: Partial<DirectorOptions> = {
  replyDelayMs: [10, 10],
  roomCooldownMs: 0,
  mentionCooldownMs: 0,
  botCooldownMs: 0,
  chatterChance: 0,
  lullMs: 0,
  streamThrottleMs: 5,
};
const aiOn = { ai: { enabled: true, dailyBudgetUsd: 5, roomDailyBudgetUsd: 1 } };

let app: FastifyInstance;
let url: string;
let claude: FakeClaude;
let alice: TestUser;
let bob: TestUser;
const sockets: ClientSocket[] = [];

beforeAll(async () => {
  claude = new FakeClaude();
  app = await createTestApp(aiOn, { replyGenerator: claude, director: fast });
  url = await listen(app);
  alice = await registerUser(app);
  bob = await registerUser(app);
});
afterEach(() => {
  while (sockets.length) sockets.pop()?.close();
  claude.script = () => ({ chunks: ['Like, ', 'totally ', 'tubular!'] });
});
afterAll(async () => {
  await app.close();
});

async function createEraRoom(target: FastifyInstance, who: TestUser, cast = ['roxy', 'trevor'], eraId = '1980s') {
  const res = await as(target, who).post('/api/rooms', { topic: 'Mall hangout', kind: 'era', eraId, cast });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().room as RoomSummary;
}

async function joinedSocket(serverUrl: string, who: TestUser, roomId: string) {
  const socket = await connect(serverUrl, { cookie: who.cookie });
  sockets.push(socket);
  const joined = await socket.timeout(3000).emitWithAck('room:join', { roomId });
  expect(joined.ok).toBe(true);
  return socket;
}

const say = (target: FastifyInstance, who: TestUser, roomId: string, body: string) =>
  as(target, who).post(`/api/rooms/${roomId}/messages`, { kind: 'text', body });

/** Collects bot:stream events until the reply ends; resolves with the saved message (if any). */
function botReply(socket: ClientSocket, roomId: string) {
  const streamed: BotStream[] = [];
  const onStream = (payload: BotStream) => {
    if (payload.roomId === roomId) streamed.push(payload);
  };
  socket.on('bot:stream', onStream);
  const saved = nextEvent(socket, 'message:new', (m: ChatMessage) => m.roomId === roomId && !!m.author?.isBot);
  const ended = nextEvent(socket, 'bot:stream:end', (e: BotStreamEnd) => e.roomId === roomId);
  return { streamed, saved, ended, stop: () => socket.off('bot:stream', onStream) };
}

describe('GET /api/eras', () => {
  it('lists the decades and their characters', async () => {
    const res = await as(app, alice).get('/api/eras');
    expect(res.statusCode).toBe(200);
    const body = res.json() as ErasResponse;
    expect(body.enabled).toBe(true);
    expect(body.eras.map((era) => era.id)).toEqual(['1920s', '1950s', '1960s', '1970s', '1980s', '1990s']);
    for (const era of body.eras) expect(era.characters).toHaveLength(4);
    expect(body.eras[4]?.characters[0]).toMatchObject({ id: 'roxy', name: 'Roxy', username: 'Roxy_85' });
  });
});

describe('creating era rooms', () => {
  it('validates the decade and the cast', async () => {
    const post = (body: object) => as(app, alice).post('/api/rooms', { topic: 'Era', kind: 'era', ...body });
    expect((await post({ eraId: '1880s', cast: ['roxy', 'trevor'] })).statusCode).toBe(400);
    expect((await post({ eraId: '1980s', cast: ['roxy'] })).json().error).toBe('Pick at least 2 characters');
    expect((await post({ eraId: '1980s', cast: ['roxy', 'roxy'] })).statusCode).toBe(400);
    expect((await post({ eraId: '1980s', cast: ['roxy', 'trevor', 'chad', 'linda', 'mabel'] })).statusCode).toBe(400);
    expect((await post({ eraId: '1980s', cast: ['roxy', 'mabel'] })).json().error).toBe('Pick characters from The Eighties');
  });

  it('returns the era and its cast, flagged as AI', async () => {
    const room = await createEraRoom(app, alice, ['roxy', 'chad']);
    expect(room.kind).toBe('era');
    expect(room.era).toMatchObject({ id: '1980s', label: 'The Eighties', year: 1985 });
    expect(room.era?.cast.map((c) => [c.username, c.isBot, c.name])).toEqual([
      ['Roxy_85', true, 'Roxy'],
      ['Chad_85', true, 'Chad'],
    ]);
    expect(room.owner.isBot).toBe(false);
  });
});

describe('when characters speak', () => {
  it('streams a reply when a character is mentioned, then saves it as their message', async () => {
    // The reply asks another character a question, which must not set off a reply in turn.
    claude.script = () => ({ chunks: ['Like, ', 'totally ', 'tubular! ', 'Right, @Trevor?'] });
    const room = await createEraRoom(app, alice);
    const socket = await joinedSocket(url, bob, room.id);
    const reply = botReply(socket, room.id);
    const before = claude.calls.length;

    expect((await say(app, alice, room.id, "@Roxy what's good on MTV")).statusCode).toBe(201);
    const saved = await reply.saved;
    const end = await reply.ended;
    reply.stop();

    expect(saved.author).toMatchObject({ username: 'Roxy_85', isBot: true });
    expect(saved.body).toBe('Like, totally tubular! Right, @Trevor?');
    expect(end.messageId).toBe(saved.id);
    // The first event is the "typing" bubble; later ones grow toward the full text.
    expect(reply.streamed[0]?.text).toBe('');
    expect(reply.streamed.at(-1)?.text).toBe('Like, totally tubular! Right, @Trevor?');
    expect(reply.streamed.every((event) => event.streamId === end.streamId && event.bot.username === 'Roxy_85')).toBe(true);

    // The request sent to Claude.
    expect(claude.calls).toHaveLength(before + 1);
    const params = claude.calls.at(-1)!;
    expect(params).toMatchObject({
      model: 'claude-opus-5-5',
      thinking: { type: 'adaptive' },
      output_config: { effort: 'low' },
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
    });
    const system = params.system as { text: string; cache_control?: unknown }[];
    expect(system[0]?.cache_control).toEqual({ type: 'ephemeral' });
    expect(system[0]?.text).toContain('It is late July 1985');
    expect(system[0]?.text).toContain('@Linda_85'); // every character of the era is in the cached block
    expect(system[1]?.cache_control).toBeUndefined();
    expect(system[1]?.text).toContain('In this reply you are Roxy (@Roxy_85).');
    expect(system[1]?.text).toContain('Trevor (@Trevor_85)');
    expect(JSON.stringify(params.messages)).toContain("@Roxy what's good on MTV");

    // Spending is recorded.
    const [usage] = await app.ctx.db.select().from(aiUsage).where(eq(aiUsage.roomId, room.id));
    expect(usage).toMatchObject({ outcome: 'posted', costMicros: 6000, inputTokens: 1000, outputTokens: 100 });

    // Characters never answer characters.
    await expectNoEvent(socket, 'bot:stream', 300);
    expect(claude.calls).toHaveLength(before + 1);
  });

  it('shares an era photo when the reply asks for one, and only once per room', async () => {
    claude.script = () => ({ chunks: ['Check out ', 'the Statue of Liberty! ', '[photo:statue', '-of-liberty]'] });
    const room = await createEraRoom(app, alice);
    const socket = await joinedSocket(url, alice, room.id);
    const reply = botReply(socket, room.id);
    await say(app, alice, room.id, '@Roxy seen anything cool lately?');
    const saved = await reply.saved;
    reply.stop();
    expect(saved).toMatchObject({
      kind: 'image',
      body: 'Check out the Statue of Liberty!',
      attachment: {
        url: '/uploads/era-1980s-statue-of-liberty.jpg',
        alt: expect.stringContaining('Statue of Liberty'),
        credit: expect.stringContaining('Public domain'),
      },
    });
    // The tag never shows while streaming.
    for (const update of reply.streamed) expect(update.text).not.toContain('[');
    expect((await app.inject({ method: 'GET', url: saved.attachment!.url })).statusCode).toBe(200);

    // Next time, the character is told it's been shared, and a repeat is posted as plain text.
    const again = botReply(socket, room.id);
    await say(app, alice, room.id, '@Roxy show me again?');
    const second = await again.saved;
    again.stop();
    expect(second).toMatchObject({ kind: 'text', body: 'Check out the Statue of Liberty!', attachment: null });
    const role = (claude.calls.at(-1)!.system as { text: string }[])[1]!.text;
    expect(role).toContain("Photos already shared here (don't share these again): statue-of-liberty.");
  });

  it('answers questions without a mention', async () => {
    const room = await createEraRoom(app, alice);
    const socket = await joinedSocket(url, alice, room.id);
    const reply = botReply(socket, room.id);
    await say(app, alice, room.id, 'anyone seen Back to the Future yet?');
    const saved = await reply.saved;
    reply.stop();
    expect(['Roxy_85', 'Trevor_85']).toContain(saved.author?.username);
  });

  it('stays quiet for plain statements when chatter is off, and in ordinary rooms', async () => {
    const room = await createEraRoom(app, alice);
    const socket = await joinedSocket(url, alice, room.id);
    const before = claude.calls.length;
    await say(app, alice, room.id, 'just got back from the mall');
    await expectNoEvent(socket, 'bot:stream', 300);

    const plain = (await as(app, alice).post('/api/rooms', { topic: 'Plain', kind: 'general' })).json().room.id as string;
    const other = await joinedSocket(url, alice, plain);
    await say(app, alice, plain, '@Roxy are you here?');
    await expectNoEvent(other, 'bot:stream', 300);
    expect(claude.calls).toHaveLength(before);
  });

  it('drops the reply when every model declines', async () => {
    claude.script = () => ({ chunks: ['I was going to say'], stopReason: 'refusal' });
    const room = await createEraRoom(app, alice);
    const socket = await joinedSocket(url, alice, room.id);
    const streamed: BotStream[] = [];
    socket.on('bot:stream', (payload) => streamed.push(payload));

    await say(app, alice, room.id, '@Trevor hey');
    const end = await nextEvent(socket, 'bot:stream:end', (e) => e.roomId === room.id);
    expect(end.messageId).toBeNull();
    // Whatever partial text was shown is removed by the end event; nothing is saved.
    expect(streamed.every((event) => 'I was going to say'.startsWith(event.text))).toBe(true);

    const history = await app.ctx.db.select().from(messages).where(eq(messages.roomId, room.id));
    expect(history.map((m) => m.body)).toEqual(['@Trevor hey']);
    const [usage] = await app.ctx.db.select().from(aiUsage).where(eq(aiUsage.roomId, room.id));
    expect(usage?.outcome).toBe('refused');
  });

  it("goes quiet once a room's daily budget is spent", async () => {
    const room = await createEraRoom(app, alice);
    const socket = await joinedSocket(url, alice, room.id);
    await app.ctx.db.insert(aiUsage).values({ roomId: room.id, model: MODEL, outcome: 'posted', costMicros: 1_000_000 });
    const before = claude.calls.length;
    await say(app, alice, room.id, '@Roxy you there?');
    await expectNoEvent(socket, 'bot:stream', 300);
    expect(claude.calls).toHaveLength(before);
  });
});

describe('AI character accounts', () => {
  it("can't sign in, be friended or be invited", async () => {
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'Roxy_85', password: '!ai-character' } });
    expect(login.statusCode).toBe(401);

    const friend = await as(app, alice).post('/api/friends/requests', { username: 'Roxy_85' });
    expect(friend.statusCode).toBe(400);
    expect(friend.json().error).toContain('AI character');

    const room = (await as(app, alice).post('/api/rooms', { topic: 'Invite', kind: 'general' })).json().room.id;
    expect((await as(app, alice).post(`/api/rooms/${room}/invites`, { username: 'Roxy_85' })).statusCode).toBe(400);
  });

  it('have a character profile listing the rooms they appear in', async () => {
    const room = await createEraRoom(app, bob, ['linda', 'chad']);
    const res = await as(app, alice).get('/api/users/Linda_85');
    expect(res.statusCode).toBe(200);
    const profile = res.json();
    expect(profile.user.isBot).toBe(true);
    expect(profile.isFriend).toBe(false);
    expect(profile.character).toMatchObject({ name: 'Linda', era: { id: '1980s', year: 1985 } });
    expect(profile.rooms.map((r: RoomSummary) => r.id)).toContain(room.id);

    const human = (await as(app, alice).get(`/api/users/${bob.user.username}`)).json();
    expect(human.character).toBeNull();
    expect(human.user.isBot).toBe(false);
  });
});

describe('with AI switched off', () => {
  it("reports it and won't create era rooms", async () => {
    const off = await createTestApp();
    try {
      const carol = await registerUser(off);
      expect((await as(off, carol).get('/api/eras')).json().enabled).toBe(false);
      const res = await as(off, carol).post('/api/rooms', { topic: 'Era', kind: 'era', eraId: '1980s', cast: ['roxy', 'chad'] });
      expect(res.statusCode).toBe(400);
    } finally {
      await off.close();
    }
  });
});

describe('pacing', () => {
  let paced: FastifyInstance;
  let pacedUrl: string;
  let pacedClaude: FakeClaude;
  let dana: TestUser;

  beforeAll(async () => {
    pacedClaude = new FakeClaude();
    paced = await createTestApp(aiOn, {
      replyGenerator: pacedClaude,
      director: { ...fast, roomCooldownMs: 10_000, lullMs: 200 },
    });
    pacedUrl = await listen(paced);
    dana = await registerUser(paced);
  });
  afterAll(async () => {
    await paced.close();
  });

  it('waits out the room cooldown between replies', async () => {
    const room = await createEraRoom(paced, dana, ['dottie', 'rusty'], '1950s');
    const socket = await joinedSocket(pacedUrl, dana, room.id);
    const first = botReply(socket, room.id);
    await say(paced, dana, room.id, 'who likes Elvis?');
    await first.ended;
    first.stop();

    const calls = pacedClaude.calls.length;
    await say(paced, dana, room.id, 'and Little Richard?');
    await expectNoEvent(socket, 'bot:stream', 400);
    expect(pacedClaude.calls).toHaveLength(calls);
  });

  it('breaks a silence once, then waits for a person to speak', async () => {
    const room = await createEraRoom(paced, dana, ['sunny', 'frank'], '1960s');
    const socket = await joinedSocket(pacedUrl, dana, room.id);
    const lull = botReply(socket, room.id);
    await say(paced, dana, room.id, 'just watched the Moon landing again');
    const saved = await lull.saved;
    lull.stop();
    expect(['Sunny_69', 'Frank_69']).toContain(saved.author?.username);
    const params = pacedClaude.calls.at(-1)!;
    expect((params.system as { text: string }[])[1]?.text).toContain('The chat has gone quiet');

    await expectNoEvent(socket, 'bot:stream', 600);
  });
});
