import { createRoomSchema, extractYouTubeId, type CreateRoomInput, type RoomKind, type RoomSummary } from '@chatit/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CirclePlay, Hash, Lock } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { YouTubeEmbed } from '../components/Media';
import { Button, ErrorNotice, Field } from '../components/ui';
import { keys, useDocumentTitle } from '../hooks/queries';
import { api, errorMessage } from '../lib/api';
import { cn, issuesByField } from '../lib/format';

function KindOption(props: { active: boolean; onClick: () => void; icon: ReactNode; title: string; text: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={props.active}
      onClick={props.onClick}
      className={cn(
        'flex flex-1 items-start gap-3 rounded-xl border p-3 text-left transition-colors',
        props.active ? 'border-violet-500 bg-violet-500/10' : 'border-ink-600 hover:border-ink-600 hover:bg-ink-800',
      )}
    >
      <span className={cn('mt-0.5', props.active ? 'text-violet-300' : 'text-zinc-500')}>{props.icon}</span>
      <span>
        <span className="block text-sm font-semibold">{props.title}</span>
        <span className="block text-xs text-zinc-400">{props.text}</span>
      </span>
    </button>
  );
}

export function CreateRoomPage() {
  useDocumentTitle('New room');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [topic, setTopic] = useState('');
  const [kind, setKind] = useState<RoomKind>('general');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const create = useMutation({
    mutationFn: (input: CreateRoomInput) => api<{ room: RoomSummary }>('/rooms', { method: 'POST', json: input }),
    onSuccess: ({ room }) => {
      queryClient.setQueryData(keys.room(room.id), room);
      void queryClient.invalidateQueries({ queryKey: keys.rooms });
      void navigate(`/r/${room.id}`);
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = createRoomSchema.safeParse({
      topic,
      kind,
      ...(kind === 'youtube' ? { youtubeUrl } : {}),
      ...(isPrivate ? { password } : {}),
    });
    if (!parsed.success) return setErrors(issuesByField(parsed.error.issues));
    if (isPrivate && !password) return setErrors({ password: 'Choose a password, or make the room public' });
    setErrors({});
    create.mutate(parsed.data);
  };

  const videoId = kind === 'youtube' ? extractYouTubeId(youtubeUrl.trim()) : null;

  return (
    <div className="mx-auto max-w-xl px-4 py-8">
      <h1 className="text-2xl font-bold tracking-tight">Start a room</h1>
      <p className="mt-1 text-sm text-zinc-400">Rooms stay open, so people can come back to the conversation.</p>

      <form onSubmit={onSubmit} noValidate className="mt-8 flex flex-col gap-6">
        {create.error && <ErrorNotice>{errorMessage(create.error)}</ErrorNotice>}

        <Field
          label="Topic"
          placeholder="What's this room about?"
          autoFocus
          maxLength={80}
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          error={errors.topic}
        />

        <div className="flex flex-col gap-2" role="radiogroup" aria-label="Room type">
          <span className="text-sm font-medium text-zinc-300">Type</span>
          <div className="flex flex-col gap-2 sm:flex-row">
            <KindOption
              active={kind === 'general'}
              onClick={() => setKind('general')}
              icon={<Hash className="size-5" />}
              title="Chat room"
              text="Messages, images and clips."
            />
            <KindOption
              active={kind === 'youtube'}
              onClick={() => setKind('youtube')}
              icon={<CirclePlay className="size-5" />}
              title="Watch party"
              text="Chat around a pinned YouTube video."
            />
          </div>
        </div>

        {kind === 'youtube' && (
          <div className="flex flex-col gap-3">
            <Field
              label="YouTube link"
              placeholder="https://www.youtube.com/watch?v=…"
              inputMode="url"
              value={youtubeUrl}
              onChange={(e) => setYoutubeUrl(e.target.value)}
              error={errors.youtubeUrl}
            />
            {videoId && <YouTubeEmbed videoId={videoId} />}
          </div>
        )}

        <div className="flex flex-col gap-3 rounded-xl border border-ink-700 p-4">
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={isPrivate}
              onChange={(e) => setIsPrivate(e.target.checked)}
              className="mt-1 size-4 accent-violet-500"
            />
            <span>
              <span className="flex items-center gap-1.5 text-sm font-semibold">
                <Lock className="size-3.5" aria-hidden /> Private room
              </span>
              <span className="block text-xs text-zinc-400">
                People need the password to read or post. Friends you invite get in without it.
              </span>
            </span>
          </label>
          {isPrivate && (
            <Field
              label="Room password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={errors.password}
              hint="At least 4 characters. Share it only with people you want in."
            />
          )}
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => void navigate(-1)}>
            Cancel
          </Button>
          <Button type="submit" loading={create.isPending}>
            Create room
          </Button>
        </div>
      </form>
    </div>
  );
}
