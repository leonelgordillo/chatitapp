import type { ChatMessage } from '@chatit/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { Toaster } from './components/Toaster';
import { meKey } from './hooks/auth';
import { RealtimeProvider } from './hooks/realtime';
import { setUnauthorizedHandler } from './lib/api';
import { alice, FakeSocket, lockedRoom, lofiRoom, me, message, mockApi } from './test/fixtures';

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
