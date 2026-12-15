import type { ChatMessage } from '@chatit/shared';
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
import { alice, eras, FakeSocket, lockedRoom, lofiRoom, mallRoom, me, message, mockApi, roxy } from './test/fixtures';

const sockets = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('./lib/socket', () => ({ getSocket: () => sockets.current }));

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

  it('sends people to sign in when their session expires mid-use', async () => {
    mockApi(signedIn);
    renderApp('/rooms');
    expect(await screen.findByText('Late night lo-fi')).toBeTruthy();
    act(() => socket.fire('connect_error', new Error('unauthorized')));
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeTruthy();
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
    // The watch party's pinned video is ready to play.
    expect(screen.getByRole('button', { name: 'Play YouTube video' })).toBeTruthy();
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
    await user.click(screen.getByRole('button', { name: 'Create room' }));
    await waitFor(() => expect(api.mock.calls.some(([url, init]) => url === '/api/rooms' && init?.method === 'POST')).toBe(true));
    const post = api.mock.calls.find(([url, init]) => url === '/api/rooms' && init?.method === 'POST');
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      topic: 'The Eighties',
      kind: 'era',
      eraId: '1950s',
      cast: ['dottie', 'rusty'],
    });
  });
});
