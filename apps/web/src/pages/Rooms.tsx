import { MessagesSquare, Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { RoomCard } from '../components/RoomCard';
import { EmptyState, ErrorNotice, Spinner } from '../components/ui';
import { useMe } from '../hooks/auth';
import { useDocumentTitle, useRooms } from '../hooks/queries';
import { errorMessage } from '../lib/api';
import { cn } from '../lib/format';

const filters = [
  { id: 'all', label: 'All' },
  { id: 'live', label: 'Live now' },
  { id: 'watch', label: 'Watch parties' },
  { id: 'era', label: 'Era rooms' },
  { id: 'mine', label: 'Mine' },
] as const;

type Filter = (typeof filters)[number]['id'];

export function RoomsPage() {
  useDocumentTitle('Rooms');
  const rooms = useRooms();
  const { data: me } = useMe();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (rooms.data ?? [])
      .filter((room) => {
        if (filter === 'live') return room.online > 0;
        if (filter === 'watch') return room.kind === 'youtube';
        if (filter === 'era') return room.kind === 'era';
        if (filter === 'mine') return room.owner.id === me?.id;
        return true;
      })
      .filter((room) => !query || room.topic.toLowerCase().includes(query) || room.owner.username.toLowerCase().includes(query))
      .sort((a, b) => Number(b.online > 0) - Number(a.online > 0) || b.createdAt.localeCompare(a.createdAt));
  }, [rooms.data, filter, search, me?.id]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Rooms</h1>
          <p className="mt-1 text-sm text-zinc-400">Jump into a conversation or start your own.</p>
        </div>
        <label className="relative w-full sm:w-72">
          <span className="sr-only">Search rooms</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-500" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search topics or people"
            className="w-full rounded-lg border border-ink-600 bg-ink-900 py-2 pr-3 pl-9 text-sm placeholder:text-zinc-500 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/30 focus:outline-none"
          />
        </label>
      </div>

      <div className="mt-6 flex gap-1 overflow-x-auto" role="tablist" aria-label="Filter rooms">
        {filters.map((f) => (
          <button
            key={f.id}
            role="tab"
            aria-selected={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={cn(
              'shrink-0 rounded-full px-3 py-1.5 text-sm font-medium transition-colors',
              filter === f.id ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:bg-ink-800 hover:text-zinc-100',
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {rooms.isPending ? (
          <Spinner />
        ) : rooms.isError ? (
          <ErrorNotice>{errorMessage(rooms.error)}</ErrorNotice>
        ) : visible.length === 0 ? (
          <EmptyState icon={<MessagesSquare className="size-10" />} title={rooms.data.length === 0 ? 'No rooms yet' : 'No rooms match'}>
            {rooms.data.length === 0 ? 'Be the first: start a room and invite some friends.' : 'Try another search or filter.'}
            <div className="mt-5">
              <Link
                to="/rooms/new"
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-500"
              >
                <Plus className="size-4" aria-hidden /> New room
              </Link>
            </div>
          </EmptyState>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {visible.map((room) => (
              <RoomCard key={room.id} room={room} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
