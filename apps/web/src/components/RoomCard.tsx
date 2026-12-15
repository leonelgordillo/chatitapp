import { youtubeThumbnailUrl, type RoomSummary } from '@chatit/shared';
import { CirclePlay, Hash, Hourglass, Lock, Users } from 'lucide-react';
import { Link } from 'react-router';
import { hueOf, timeAgo } from '../lib/format';
import { Avatar } from './ui';

export function RoomCard({ room }: { room: RoomSummary }) {
  const hue = hueOf(room.id);
  return (
    <Link
      to={`/r/${room.id}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-ink-700 bg-ink-850 transition-colors hover:border-violet-500/50 hover:bg-ink-800"
    >
      <div
        className="relative aspect-[16/7] overflow-hidden"
        style={{ background: `linear-gradient(135deg, hsl(${hue} 60% 28%), hsl(${(hue + 50) % 360} 55% 16%))` }}
      >
        {room.kind === 'youtube' && room.youtubeId ? (
          <img
            src={youtubeThumbnailUrl(room.youtubeId)}
            alt=""
            loading="lazy"
            className="absolute inset-0 size-full object-cover opacity-80 transition-opacity group-hover:opacity-100"
          />
        ) : room.era ? (
          <span className="absolute right-4 bottom-1 text-5xl font-black tracking-tight text-white/15" aria-hidden>
            {room.era.year}
          </span>
        ) : (
          <Hash className="absolute right-4 bottom-2 size-16 text-white/10" aria-hidden />
        )}
        <div className="absolute top-2 left-2 flex gap-1.5">
          {room.online > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white backdrop-blur">
              <span className="size-1.5 rounded-full bg-emerald-400" aria-hidden />
              {room.online} here
            </span>
          )}
          {room.kind === 'youtube' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white backdrop-blur">
              <CirclePlay className="size-3 text-red-400" aria-hidden /> Watch party
            </span>
          )}
          {room.era && (
            <span className="inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white backdrop-blur">
              <Hourglass className="size-3 text-amber-300" aria-hidden /> {room.era.label}
            </span>
          )}
        </div>
        {room.isPrivate && (
          <span
            className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white backdrop-blur"
            title={room.hasAccess ? 'Private room (you have access)' : 'Password required'}
          >
            <Lock className="size-3" aria-hidden />
            {room.hasAccess ? 'Private' : 'Locked'}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <h3 className="line-clamp-2 font-semibold text-zinc-100">{room.topic}</h3>
        <div className="mt-auto flex items-center gap-2 text-xs text-zinc-400">
          <Avatar user={room.owner} size="xs" />
          <span className="truncate">{room.owner.username}</span>
          <span aria-hidden>·</span>
          <span className="shrink-0">{timeAgo(room.createdAt)}</span>
          {room.online === 0 && (
            <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-zinc-500">
              <Users className="size-3" aria-hidden /> quiet
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}
