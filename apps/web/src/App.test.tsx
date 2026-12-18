import type { ChatMessage, LessonRound, RoomSummary, UserSummary, WatchState } from '@chatit/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { Toaster } from './components/Toaster';
import { meKey } from './hooks/auth';
import { RealtimeProvider } from './hooks/realtime';
import { setUnauthorizedHandler } from './lib/api';
import type { PlayerEvents, VideoPlayer } from './lib/watch';
import { alice, eras, FakeSocket, guide, lessonRoom, lockedRoom, lofiRoom, mallRoom, me, message, mockApi, roxy } from './test/fixtures';

const sockets = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('./lib/socket', () => ({ getSocket: () => sockets.current }));

/** Stands in for YouTube's player. */
class FakePlayer implements VideoPlayer {
  time = 0;
  playing = false;
  loaded: [videoId: string, start: number, play: boolean][] = [];
  calls: string[] = [];
  load(videoId: string, start: number, play: boolean) {
    this.loaded.push([videoId, start, play]);
    this.time = start;
    this.playing = play;
  }
  play() {
    this.calls.push('play');
    this.playing = true;
  }
  pause() {
    this.calls.push('pause');
    this.playing = false;
  }
  seek(seconds: number) {
    this.calls.push(`seek:${Math.round(seconds)}`);
    this.time = seconds;
  }
  currentTime = () => this.time;
  duration = () => 300;
  isPlaying = () => this.playing;
  setVolume() {}
  setMuted() {}
  destroy() {}
}
const players = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock('./lib/watch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./lib/watch')>()),
  createYouTubePlayer: (_host: HTMLElement, events: PlayerEvents) => {
    const player = new FakePlayer();
    players.list.push(player);
    setTimeout(() => events.onReady());
    return player;
  },
}));
const lastPlayer = () => players.list.at(-1) as FakePlayer;

let socket: FakeSocket;
beforeEach(() => {
  socket = new FakeSocket();
  sockets.current = socket;
});

const signedOut = { 'GET /api/auth/me': () => [401, { error: 'You need to sign in first' }] as [number, unknown] };
const signedIn = {
  'GET /api/auth/me': () => [200, { user: me }] as [number, unknown],
  'GET /api/rooms': () => [200, { rooms: [lofiRoom, lockedRoom] }] as [number, unknown],
  'GET /api/friends': () => [200, { friends: [], incoming: [], outgoing: [] }] as [number, unknown],
  'GET /api/notifications': () => [200, { notifications: [] }] as [number, unknown],
};

function renderApp(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  setUnauthorizedHandler(() => queryClient.setQueryData(meKey, null));
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Toaster>
          <RealtimeProvider>
            <App />
          </RealtimeProvider>
        </Toaster>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('routing and auth', () => {
  it('shows the landing page to visitors and sends app routes to sign in', async () => {
    mockApi(signedOut);
    const { unmount } = renderApp('/');
    expect(await screen.findByRole('heading', { level: 1, name: /watching together/ })).toBeTruthy();
    unmount();

    renderApp('/rooms');
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeTruthy();
    expect(socket.connected).toBe(false);
  });

  it('validates the sign-in form before calling the server', async () => {
    const api = mockApi(signedOut);
    renderApp('/login');
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Enter your username')).toBeTruthy();
    expect(api).not.toHaveBeenCalledWith('/api/auth/login', expect.anything());
  });

  it('signs in, connects the socket and shows the rooms', async () => {
    const api = mockApi({ ...signedOut, ...signedIn, 'GET /api/auth/me': signedOut['GET /api/auth/me'], 'POST /api/auth/login': () => [200, { user: me }] });
    renderApp('/login');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Username'), 'leo');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-1');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Rooms' })).toBeTruthy();
    expect(await screen.findByText('Late night lo-fi')).toBeTruthy();
    expect(screen.getByText('Secret plans')).toBeTruthy();
    expect(socket.connected).toBe(true);

    const login = api.mock.calls.find(([url]) => url === '/api/auth/login');
    expect(JSON.parse(String(login?.[1]?.body))).toEqual({ username: 'leo', password: 'correct-horse-1' });
  });

  it('asks people to confirm they are 13 or older', async () => {
    const api = mockApi({
      ...signedOut,
      ...signedIn,
      'GET /api/auth/me': signedOut['GET /api/auth/me'],
      'POST /api/auth/register': () => [201, { user: me }],
    });
    renderApp('/register');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Username'), 'leo');
    await user.type(screen.getByLabelText('Email'), 'leo@example.test');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-1');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByText('You must be 13 or older to use Chat It')).toBeTruthy();
    expect(api).not.toHaveBeenCalledWith('/api/auth/register', expect.anything());

    await user.click(screen.getByRole('checkbox', { name: "I'm 13 or older" }));
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(api.mock.calls.some(([url]) => url === '/api/auth/register')).toBe(true));
    const register = api.mock.calls.find(([url]) => url === '/api/auth/register');
    expect(JSON.parse(String(register?.[1]?.body))).toEqual({
      username: 'leo',
      email: 'leo@example.test',
      password: 'correct-horse-1',
      confirmAge: true,
    });
  });

  it('sends people to sign in when their session expires mid-use', async () => {
    mockApi(signedIn);
    renderApp('/rooms');
    expect(await screen.findByText('Late night lo-fi')).toBeTruthy();
    act(() => socket.fire('connect_error', new Error('unauthorized')));
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeTruthy();
  });
});

describe('Google sign-in', () => {
  const googleOn = { 'GET /api/auth/providers': () => [200, { google: true }] as [number, unknown] };

  it('offers Google on the sign-in page, and explains why Google sent someone back', async () => {
    mockApi({ ...signedOut, ...googleOn });
    renderApp('/login?next=%2Fr%2FRoomAAAAAA&google_error=email_taken');
    const google = await screen.findByRole('link', { name: 'Continue with Google' });
    expect(google.getAttribute('href')).toBe('/api/auth/google?next=%2Fr%2FRoomAAAAAA');
    expect(
      screen.getByText(
        "There's already a Chat It account with that email. Sign in with your password, then connect Google in your profile settings.",
      ),
    ).toBeTruthy();
  });

  it("doesn't offer Google when the server has no Google client", async () => {
    const api = mockApi({ ...signedOut, 'GET /api/auth/providers': () => [200, { google: false }] });
    renderApp('/register');
    expect(await screen.findByRole('heading', { name: 'Create your account' })).toBeTruthy();
    await waitFor(() => expect(api.mock.calls.some(([url]) => url === '/api/auth/providers')).toBe(true));
    expect(screen.queryByRole('link', { name: 'Continue with Google' })).toBeNull();
  });

  it('has new Google users pick a username and confirm their age', async () => {
    const api = mockApi({
      ...signedIn,
      ...signedOut,
      'GET /api/auth/google/signup': () => [200, { email: 'leo@gmail.com', suggestedUsername: 'Leo_G' }],
      'POST /api/auth/google/signup': () => [201, { user: me, next: '/rooms' }],
    });
    renderApp('/welcome/google');
    const username = (await screen.findByLabelText('Username')) as HTMLInputElement;
    await waitFor(() => expect(username.value).toBe('Leo_G'));
    expect(screen.getByText(/Signing up with Google as leo@gmail.com/)).toBeTruthy();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByText('You must be 13 or older to use Chat It')).toBeTruthy();
    expect(api).not.toHaveBeenCalledWith('/api/auth/google/signup', expect.objectContaining({ method: 'POST' }));

    await user.clear(username);
    await user.type(username, 'leo');
    await user.click(screen.getByRole('checkbox', { name: "I'm 13 or older" }));
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Late night lo-fi')).toBeTruthy();
    const post = api.mock.calls.find(([url, init]) => url === '/api/auth/google/signup' && init?.method === 'POST');
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ username: 'leo', confirmAge: true });
  });

  it('says so when a Google sign-up has expired', async () => {
    mockApi({
      ...signedOut,
      'GET /api/auth/google/signup': () => [404, { error: 'That Google sign-up has expired. Try “Continue with Google” again.' }],
    });
    renderApp('/welcome/google');
    expect(await screen.findByText('That Google sign-up has expired. Try “Continue with Google” again.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Continue with Google' }).getAttribute('href')).toBe('/api/auth/google');
  });

  it('lets Google-only accounts add a password before disconnecting Google', async () => {
    const googleOnly = { ...me, hasPassword: false, googleConnected: true };
    const api = mockApi({
      ...signedIn,
      ...googleOn,
      'GET /api/auth/me': () => [200, { user: googleOnly }],
      'GET /api/users/leo': () => [200, { user: { ...me, createdAt: me.createdAt }, rooms: [], isFriend: false, character: null }],
      'POST /api/me/password': () => [204, null],
    });
    renderApp('/u/leo');
    expect(await screen.findByText('Connected. You can sign in with Google.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Disconnect Google' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('heading', { name: 'Add a password' })).toBeTruthy();
    expect(screen.queryByLabelText('Current password')).toBeNull();

    const user = userEvent.setup();
    await user.type(screen.getByLabelText('New password'), 'correct-horse-1');
    await user.click(screen.getByRole('button', { name: 'Add password' }));
    await waitFor(() => expect(api.mock.calls.some(([url]) => url === '/api/me/password')).toBe(true));
    const post = api.mock.calls.find(([url]) => url === '/api/me/password');
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ newPassword: 'correct-horse-1' });
  });

  it('offers to connect Google, and says how it went', async () => {
    mockApi({
      ...signedIn,
      ...googleOn,
      'GET /api/users/leo': () => [200, { user: { ...me, createdAt: me.createdAt }, rooms: [], isFriend: false, character: null }],
    });
    renderApp('/u/leo?google_error=already_connected');
    const connect = await screen.findByRole('link', { name: 'Connect Google' });
    expect(connect.getAttribute('href')).toBe('/api/auth/google?link=1');
    expect(await screen.findByText('That Google account is already connected to another Chat It account.')).toBeTruthy();
  });
});

describe('rooms list', () => {
  it('filters by type and search, and keeps head-counts live', async () => {
    mockApi(signedIn);
    renderApp('/rooms');
    expect(await screen.findByText('Late night lo-fi')).toBeTruthy();

    const user = userEvent.setup();
    await user.click(screen.getByRole('tab', { name: 'Watch parties' }));
    expect(screen.queryByText('Secret plans')).toBeNull();
    await user.click(screen.getByRole('tab', { name: 'All' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search rooms' }), 'secret');
    expect(screen.queryByText('Late night lo-fi')).toBeNull();
    expect(screen.getByText('Secret plans')).toBeTruthy();

    act(() => socket.fire('lobby:online', { roomId: lockedRoom.id, online: 5 }));
    expect(await screen.findByText('5 here')).toBeTruthy();
  });
});

describe('a chat room', () => {
  const history: ChatMessage[] = [message({ id: 1, body: 'welcome to the room' })];

  function openRoom() {
    mockApi({
      ...signedIn,
      [`GET /api/rooms/${lofiRoom.id}`]: () => [200, { room: lofiRoom }],
      [`GET /api/rooms/${lofiRoom.id}/messages`]: () => [200, { messages: history, hasMore: false }],
    });
    socket.ack.mockImplementation(async (event: string, payload: unknown) => {
      if (event === 'room:join') return { ok: true, users: [alice, me] };
      if (event === 'message:send') {
        const input = payload as { body: string };
        return { ok: true, message: message({ id: 2, body: input.body, author: me }) };
      }
      return { ok: false, error: 'unexpected' };
    });
    renderApp(`/r/${lofiRoom.id}`);
  }

  it('loads history, joins over the socket and shows who is here', async () => {
    openRoom();
    expect(await screen.findByText('welcome to the room')).toBeTruthy();
    expect(socket.ack).toHaveBeenCalledWith('room:join', { roomId: lofiRoom.id });
    const people = screen.getAllByRole('complementary', { name: 'People here' })[0]!;
    expect(await within(people).findByText('alice')).toBeTruthy();
    expect(within(people).getByText('leo')).toBeTruthy();
    // A YouTube room opens with its watch party.
    expect(screen.getByRole('region', { name: 'Watch party' })).toBeTruthy();
  });

  it('sends messages and shows live ones for this room only', async () => {
    openRoom();
    await screen.findByText('welcome to the room');
    await screen.findAllByText('alice');

    const user = userEvent.setup();
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'hey all{Enter}');
    expect(socket.ack).toHaveBeenCalledWith('message:send', { kind: 'text', roomId: lofiRoom.id, body: 'hey all' });
    expect(await screen.findByText('hey all')).toBeTruthy();

    act(() => {
      socket.fire('message:new', message({ id: 3, body: 'live from alice' }));
      socket.fire('message:new', message({ id: 4, roomId: 'OtherRoom1', body: 'from another room' }));
      // A duplicate delivery (socket echo of a message we already have) is ignored.
      socket.fire('message:new', message({ id: 3, body: 'live from alice' }));
    });
    expect(await screen.findByText('live from alice')).toBeTruthy();
    expect(screen.getAllByText('live from alice')).toHaveLength(1);
    expect(screen.queryByText('from another room')).toBeNull();
  });

  it('shows typing indicators from other people', async () => {
    openRoom();
    await screen.findByText('welcome to the room');
    act(() => socket.fire('room:typing', { roomId: lofiRoom.id, user: alice }));
    expect(await screen.findByText('alice is typing…')).toBeTruthy();
  });

  it('asks for the password instead of loading a locked room', async () => {
    const api = mockApi({ ...signedIn, [`GET /api/rooms/${lockedRoom.id}`]: () => [200, { room: lockedRoom }] });
    renderApp(`/r/${lockedRoom.id}`);
    expect(await screen.findByRole('button', { name: 'Join room' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Secret plans' })).toBeTruthy();
    expect(api.mock.calls.some(([url]) => String(url).includes('/messages'))).toBe(false);
    expect(socket.ack).not.toHaveBeenCalledWith('room:join', expect.anything());
  });

  it('says so when a room does not exist', async () => {
    mockApi({ ...signedIn, 'GET /api/rooms/NoSuchRoom': () => [404, { error: 'Room not found' }] });
    renderApp('/r/NoSuchRoom');
    expect(await screen.findByRole('heading', { name: 'Room not found' })).toBeTruthy();
  });
});

describe('an era room', () => {
  function openMall() {
    mockApi({
      ...signedIn,
      [`GET /api/rooms/${mallRoom.id}`]: () => [200, { room: mallRoom }],
      [`GET /api/rooms/${mallRoom.id}/messages`]: () => [200, { messages: [], hasMore: false }],
    });
    socket.ack.mockImplementation(async (event: string) =>
      event === 'room:join' ? { ok: true, users: [me] } : { ok: false, error: 'unexpected' },
    );
    renderApp(`/r/${mallRoom.id}`);
  }

  it('shows the decade, the characters, and how to talk to them', async () => {
    openMall();
    expect(await screen.findByText(/The Eighties, 1985/)).toBeTruthy();
    const people = screen.getAllByRole('complementary', { name: 'People here' })[0]!;
    expect(within(people).getByText('Characters · 2')).toBeTruthy();
    expect(within(people).getByText('Roxy_85')).toBeTruthy();
    expect(within(people).getByText(roxy.tagline)).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Message' }).getAttribute('placeholder')).toContain('@Roxy');
  });

  it("streams a character's reply, then swaps in the saved message", async () => {
    openMall();
    await screen.findByText(/The Eighties, 1985/);
    const stream = { roomId: mallRoom.id, streamId: 's1', bot: roxy };

    act(() => socket.fire('bot:stream', { ...stream, text: '' }));
    expect(await screen.findByText('Roxy_85 is typing…')).toBeTruthy();

    act(() => socket.fire('bot:stream', { ...stream, text: 'Like, totally' }));
    expect(await screen.findByText('Like, totally')).toBeTruthy();
    // Streams for other rooms are ignored.
    act(() => socket.fire('bot:stream', { ...stream, roomId: 'OtherRoom1', streamId: 's2', text: 'elsewhere' }));

    act(() => {
      socket.fire('message:new', message({ id: 9, roomId: mallRoom.id, author: roxy, body: 'Like, totally tubular!' }));
      socket.fire('bot:stream:end', { roomId: mallRoom.id, streamId: 's1', messageId: 9 });
    });
    const saved = await screen.findByText('Like, totally tubular!');
    expect(screen.queryByText('Like, totally')).toBeNull();
    expect(screen.queryByText('elsewhere')).toBeNull();
    // The saved message carries the AI badge next to the character's name.
    const row = saved.closest('li')!;
    expect(within(row).getByTitle('AI character')).toBeTruthy();
  });

  it('removes a reply the character dropped', async () => {
    openMall();
    await screen.findByText(/The Eighties, 1985/);
    act(() => socket.fire('bot:stream', { roomId: mallRoom.id, streamId: 's3', bot: roxy, text: 'I was going to' }));
    expect(await screen.findByText('I was going to')).toBeTruthy();
    act(() => socket.fire('bot:stream:end', { roomId: mallRoom.id, streamId: 's3', messageId: null }));
    expect(screen.queryByText('I was going to')).toBeNull();
  });
});

describe('creating an era room', () => {
  it('picks a decade and characters and sends them to the server', async () => {
    const api = mockApi({
      ...signedIn,
      'GET /api/eras': () => [200, eras],
      'POST /api/rooms': () => [201, { room: mallRoom }],
      [`GET /api/rooms/${mallRoom.id}`]: () => [200, { room: mallRoom }],
      [`GET /api/rooms/${mallRoom.id}/messages`]: () => [200, { messages: [], hasMore: false }],
    });
    renderApp('/rooms/new');
    const user = userEvent.setup();
    const eraOption = await screen.findByRole('radio', { name: /Era room/ });
    await waitFor(() => expect((eraOption as HTMLButtonElement).disabled).toBe(false));
    await user.click(eraOption);

    // The first decade is picked, with its first three characters.
    expect((screen.getByLabelText('Topic') as HTMLInputElement).value).toBe('The Eighties');
    await user.click(screen.getByRole('radio', { name: /The Fifties/ }));
    expect((screen.getByLabelText('Topic') as HTMLInputElement).value).toBe('The Eighties'); // a topic you have stays
    expect(screen.getByRole('checkbox', { name: /Dottie/ })).toHaveProperty('checked', true);
    await user.click(screen.getByRole('checkbox', { name: /Rusty/ }));
    await user.click(screen.getByRole('button', { name: 'Create room' }));
    expect(screen.getByText('Pick at least 2 characters')).toBeTruthy();

    await user.click(screen.getByRole('checkbox', { name: /Rusty/ }));
    await user.click(screen.getByRole('checkbox', { name: /Lesson room/ }));
    await user.click(screen.getByRole('button', { name: 'Create room' }));
    await waitFor(() => expect(api.mock.calls.some(([url, init]) => url === '/api/rooms' && init?.method === 'POST')).toBe(true));
    const post = api.mock.calls.find(([url, init]) => url === '/api/rooms' && init?.method === 'POST');
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      topic: 'The Eighties',
      kind: 'era',
      eraId: '1950s',
      cast: ['dottie', 'rusty'],
      lesson: true,
    });
  });
});

describe('a lesson room', () => {
  const round = (turn: number, startedBy: UserSummary = me): LessonRound => ({
    topicId: 'steel',
    title: 'Steel towns',
    startedBy,
    turn,
    turns: 12,
  });
  const roundUrl = `/api/rooms/${lessonRoom.id}/round`;

  function openLesson(extra: Record<string, (init?: RequestInit) => [number, unknown?]> = {}) {
    const api = mockApi({
      ...signedIn,
      [`GET /api/rooms/${lessonRoom.id}`]: () => [200, { room: lessonRoom }],
      [`GET /api/rooms/${lessonRoom.id}/messages`]: () => [
        200,
        {
          messages: [message({ id: 700, roomId: lessonRoom.id, author: guide, body: 'Welcome to a lesson room set in late July 1985.' })],
          hasMore: false,
        },
      ],
      ...extra,
    });
    socket.ack.mockImplementation(async (event: string) =>
      event === 'room:join' ? { ok: true, users: [me] } : { ok: false, error: 'unexpected' },
    );
    renderApp(`/r/${lessonRoom.id}`);
    return api;
  }

  it('marks the guide, and starts, follows and stops a round', async () => {
    const api = openLesson({
      [`POST ${roundUrl}`]: () => [201, { round: round(0) }],
      [`DELETE ${roundUrl}`]: () => [204],
    });
    expect(await screen.findByText(/The Eighties, 1985 · Lesson/)).toBeTruthy();
    // The guide's messages are marked as coming from the present day, and the guide is listed with the characters.
    const welcome = await screen.findByText(/Welcome to a lesson room/);
    expect(within(welcome.closest('li')!).getByText('AI · present day')).toBeTruthy();
    const people = screen.getAllByRole('complementary', { name: 'People here' })[0]!;
    expect(within(people).getByText('Characters · 3')).toBeTruthy();
    expect(within(people).getByText('Guide')).toBeTruthy();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Steel towns' }));
    const post = api.mock.calls.find(([url, init]) => url === roundUrl && init?.method === 'POST');
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ topicId: 'steel' });
    expect((await screen.findByLabelText('0 of 12 messages')).textContent).toBe('0/12');
    expect(screen.queryByRole('button', { name: 'Steel towns' })).toBeNull();

    act(() => socket.fire('lesson:round', { roomId: lessonRoom.id, round: round(5) }));
    expect(screen.getByLabelText('5 of 12 messages').textContent).toBe('5/12');
    act(() => socket.fire('lesson:round', { roomId: lessonRoom.id, round: round(12) }));
    expect(screen.getByLabelText('12 of 12 messages').textContent).toBe('wrapping up');
    // Rounds in other rooms are ignored.
    act(() => socket.fire('lesson:round', { roomId: 'OtherRoom1', round: null }));
    expect(screen.getByLabelText('12 of 12 messages')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Stop' }));
    expect(api.mock.calls.some(([url, init]) => url === roundUrl && init?.method === 'DELETE')).toBe(true);
    expect(await screen.findByRole('button', { name: 'Steel towns' })).toBeTruthy();
  });

  it('starts a round on a topic of your own, and says why one could not start', async () => {
    let posts = 0;
    const api = openLesson({
      [`POST ${roundUrl}`]: () =>
        ++posts === 1
          ? [409, { error: 'A round is already going' }]
          : [201, { round: { ...round(0), topicId: null, title: 'the jukebox' } }],
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Steel towns' }));
    expect(await screen.findByText('A round is already going')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Your own topic' }));
    await user.type(screen.getByRole('textbox', { name: 'Round topic' }), 'the jukebox');
    await user.click(screen.getByRole('button', { name: 'Start' }));
    const sent = api.mock.calls.filter(([url, init]) => url === roundUrl && init?.method === 'POST');
    expect(JSON.parse(String(sent.at(-1)?.[1]?.body))).toEqual({ topic: 'the jukebox' });
    expect(await screen.findByLabelText('0 of 12 messages')).toBeTruthy();
    expect(screen.getByText('the jukebox')).toBeTruthy();
  });

  it("doesn't offer to stop a round someone else started in their room", async () => {
    const running = { ...lessonRoom, era: { ...lessonRoom.era!, lesson: { ...lessonRoom.era!.lesson!, round: round(3, alice) } } };
    openLesson({ [`GET /api/rooms/${lessonRoom.id}`]: () => [200, { room: running }] });
    expect((await screen.findByLabelText('3 of 12 messages')).textContent).toBe('3/12');
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });
});

describe('moderation in a room', () => {
  const mine = () => message({ id: 501, roomId: mallRoom.id, author: me, body: 'my message' });
  const theirs = () => message({ id: 502, roomId: mallRoom.id, author: alice, body: 'their message' });

  function openRoom(extra: Record<string, (init?: RequestInit) => [number, unknown]> = {}) {
    const api = mockApi({
      ...signedIn,
      [`GET /api/rooms/${mallRoom.id}`]: () => [200, { room: mallRoom }],
      [`GET /api/rooms/${mallRoom.id}/messages`]: () => [200, { messages: [mine(), theirs()], hasMore: false }],
      ...extra,
    });
    socket.ack.mockImplementation(async (event: string) =>
      event === 'room:join' ? { ok: true, users: [me] } : { ok: false, error: 'unexpected' },
    );
    renderApp(`/r/${mallRoom.id}`);
    return api;
  }

  it('shows messages removed by moderation, with the reason', async () => {
    openRoom();
    await screen.findByText('their message');
    act(() =>
      socket.fire('message:removed', {
        roomId: mallRoom.id,
        messageId: 502,
        removed: { by: 'moderation', reason: 'Insulting another member' },
      }),
    );
    expect(await screen.findByText(/Removed by moderation/)).toBeTruthy();
    expect(screen.getByText(/Insulting another member/)).toBeTruthy();
    expect(screen.queryByText('their message')).toBeNull();
  });

  it('lets you delete your own message after confirming', async () => {
    const api = openRoom({ 'DELETE /api/messages/501': () => [204, null] });
    const user = userEvent.setup();
    await screen.findByText('my message');
    // Only your own messages can be deleted here (you don't own this room)...
    expect(screen.getAllByRole('button', { name: 'Delete message' })).toHaveLength(1);
    // ...and only other people's can be reported.
    expect(screen.getAllByRole('button', { name: 'Report message' })).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Delete message' }));
    await user.click(within(screen.getByRole('group', { name: 'Confirm delete' })).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Message deleted')).toBeTruthy();
    expect(api.mock.calls.some(([url, init]) => String(url).endsWith('/api/messages/501') && init?.method === 'DELETE')).toBe(true);
  });

  it('reports a message with an optional reason', async () => {
    let sent: unknown;
    openRoom({
      'POST /api/messages/502/report': (init) => {
        sent = JSON.parse(String(init?.body));
        return [204, null];
      },
    });
    const user = userEvent.setup();
    await screen.findByText('their message');
    await user.click(screen.getByRole('button', { name: 'Report message' }));
    const dialog = await screen.findByRole('dialog', { name: 'Report message' });
    await user.type(within(dialog).getByRole('textbox'), 'spam');
    await user.click(within(dialog).getByRole('button', { name: 'Report' }));
    expect(await screen.findByText("Thanks for reporting it. We'll take a look.")).toBeTruthy();
    expect(sent).toEqual({ reason: 'spam' });
  });

  it('shows moderation notices', async () => {
    openRoom();
    await screen.findByText('my message');
    act(() => socket.fire('moderation:notice', { message: 'Your message was removed: Spam' }));
    expect(await screen.findByText('Your message was removed: Spam')).toBeTruthy();
  });
});

describe('watch parties', () => {
  const watchState = (overrides: Partial<WatchState> = {}): WatchState => ({
    roomId: lofiRoom.id,
    videoId: 'dQw4w9WgXcQ',
    title: 'Never Gonna Give You Up',
    playing: true,
    position: 10,
    serverTime: Date.now(),
    control: 'owner',
    queue: [],
    lastAction: null,
    ...overrides,
  });

  function openRoom(room: RoomSummary, state: WatchState, members = [me, alice]) {
    mockApi({
      ...signedIn,
      [`GET /api/rooms/${room.id}`]: () => [200, { room }],
      [`GET /api/rooms/${room.id}/messages`]: () => [200, { messages: [], hasMore: false }],
    });
    socket.ack.mockImplementation(async (event: string) => {
      if (event === 'room:join') return { ok: true, users: members };
      if (event === 'watch:get') return { ok: true, state, now: Date.now() };
      if (event === 'watch:control') return { ok: true, state };
      return { ok: false, error: 'unexpected' };
    });
    renderApp(`/r/${room.id}`);
  }

  const controls = () =>
    socket.ack.mock.calls.filter(([event]) => event === 'watch:control').map(([, payload]) => payload as Record<string, unknown>);

  it('cues the room video, then plays in sync once you join', async () => {
    const opened = Date.now();
    openRoom(lofiRoom, watchState({ serverTime: opened }));
    const join = await screen.findByRole('button', { name: 'Join the watch party' });
    await waitFor(() => expect(lastPlayer().loaded).toHaveLength(1));
    const [videoId, start, play] = lastPlayer().loaded[0]!;
    expect(videoId).toBe('dQw4w9WgXcQ');
    // Ten seconds in when the room was opened, plus however long loading took.
    expect(start).toBeGreaterThanOrEqual(10);
    expect(start).toBeLessThanOrEqual(10 + (Date.now() - opened) / 1000 + 0.5);
    // Not before you join: browsers block sound until you click.
    expect(play).toBe(false);

    await userEvent.setup().click(join);
    expect(lastPlayer().calls).toContain('play');
    expect(screen.getByText('Never Gonna Give You Up')).toBeTruthy();
  });

  it('follows pauses and seeks from the room', async () => {
    openRoom(lofiRoom, watchState());
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Join the watch party' }));
    const player = lastPlayer();
    act(() =>
      socket.fire(
        'watch:state',
        watchState({ playing: false, position: 95, serverTime: Date.now(), lastAction: { by: alice, action: 'pause' } }),
      ),
    );
    await waitFor(() => expect(player.calls).toContain('seek:95'));
    expect(player.calls.at(-1)).toBe('pause');
    expect(screen.getByText('alice paused')).toBeTruthy();
  });

  it("leaves the controls to the owner while they're here", async () => {
    openRoom(lofiRoom, watchState());
    await screen.findByRole('button', { name: 'Join the watch party' });
    expect(await screen.findByText('alice controls playback')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Pause' }) as HTMLButtonElement).disabled).toBe(true);
    // Anyone can still suggest a video.
    expect(screen.queryByRole('button', { name: 'Play now' })).toBeNull();
  });

  it('sends play and pause when everyone may control', async () => {
    openRoom(lofiRoom, watchState({ control: 'everyone' }));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Join the watch party' }));
    await user.click(screen.getByRole('button', { name: 'Pause' }));
    expect(controls().at(-1)).toMatchObject({ roomId: lofiRoom.id, action: 'pause' });
  });

  it('starts a watch party in a general room', async () => {
    const hangout: RoomSummary = { ...lofiRoom, id: 'RoomDDDDDD', topic: 'Hangout', kind: 'general', youtubeId: null };
    // The owner isn't here, so anyone can start one.
    openRoom(hangout, watchState({ roomId: hangout.id, videoId: null, playing: false, title: null }), [me]);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Watch together' }));
    expect(screen.getByText(/Nothing's playing/)).toBeTruthy();
    await user.type(screen.getByRole('textbox', { name: 'YouTube link' }), 'https://youtu.be/9bZkp7q19f0');
    await user.click(screen.getByRole('button', { name: 'Play now' }));
    expect(controls().at(-1)).toEqual({ roomId: hangout.id, action: 'load', url: 'https://youtu.be/9bZkp7q19f0' });
  });

  it("plays suggested videos when nothing's playing yet", async () => {
    const hangout: RoomSummary = { ...lofiRoom, id: 'RoomEEEEEE', topic: 'Hangout', kind: 'general', youtubeId: null };
    const suggestion = { key: 'k1', videoId: '9bZkp7q19f0', title: 'Gangnam Style', addedBy: alice };
    openRoom(hangout, watchState({ roomId: hangout.id, videoId: null, playing: false, title: null, queue: [suggestion] }), [me]);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Watch together' }));
    expect(screen.getByText('Gangnam Style')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Play the queue' }));
    expect(controls().at(-1)).toEqual({ roomId: hangout.id, action: 'next' });
  });

  it('keeps a link the server refuses, with the reason', async () => {
    const hangout: RoomSummary = { ...lofiRoom, id: 'RoomFFFFFF', topic: 'Hangout', kind: 'general', youtubeId: null };
    openRoom(hangout, watchState({ roomId: hangout.id, videoId: null, playing: false, title: null }), [me]);
    socket.ack.mockImplementation(async (event: string) => {
      if (event === 'room:join') return { ok: true, users: [me] };
      if (event === 'watch:get') {
        return { ok: true, state: watchState({ roomId: hangout.id, videoId: null, playing: false, title: null }), now: Date.now() };
      }
      if (event === 'watch:control') return { ok: false, error: "That isn't a valid YouTube video link" };
      return { ok: false, error: 'unexpected' };
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Watch together' }));
    const input = screen.getByRole('textbox', { name: 'YouTube link' }) as HTMLInputElement;
    await user.type(input, 'https://example.com/video');
    await user.click(screen.getByRole('button', { name: 'Add to queue' }));
    expect((await screen.findByRole('alert')).textContent).toBe("That isn't a valid YouTube video link");
    expect(input.value).toBe('https://example.com/video');
  });
});
