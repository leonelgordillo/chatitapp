import { LESSON_TOPIC_MAX_LENGTH, type LessonRound, type RoomLesson, type StartRoundInput } from '@chatit/shared';
import { GraduationCap, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { errorMessage } from '../lib/api';
import { cn } from '../lib/format';
import { useToast } from './Toaster';
import { Button } from './ui';

interface LessonBarProps {
  lesson: RoomLesson;
  round: LessonRound | null;
  /** The room's owner and whoever started the round can stop it. */
  canStop: boolean;
  onStart: (input: StartRoundInput) => Promise<void>;
  onStop: () => Promise<void>;
}

/**
 * A lesson room's controls, under the room header: pick a topic to start a
 * guided round, or follow the one under way.
 */
export function LessonBar({ lesson, round, canStop, onStart, onStop }: LessonBarProps) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState(false);
  const [custom, setCustom] = useState('');

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
      return true;
    } catch (error) {
      toast(errorMessage(error), { tone: 'error' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const startCustom = async (event: FormEvent) => {
    event.preventDefault();
    const topic = custom.trim();
    if (!topic) return;
    if (await run(() => onStart({ topic }))) {
      setCustom('');
      setWriting(false);
    }
  };

  if (round) {
    return (
      <div className="flex items-center gap-2 border-b border-ink-700 bg-amber-400/5 px-3 py-2 text-sm sm:px-4" aria-live="polite">
        <GraduationCap className="size-4 shrink-0 text-amber-300" aria-hidden />
        <p className="min-w-0 flex-1 truncate">
          <span className="text-zinc-400">Round:</span> <span className="font-medium text-zinc-100">{round.title}</span>
        </p>
        <span className="shrink-0 text-xs text-zinc-400 tabular-nums" aria-label={`${round.turn} of ${round.turns} messages`}>
          {round.turn < round.turns ? `${round.turn}/${round.turns}` : 'wrapping up'}
        </span>
        {canStop && (
          <Button size="sm" variant="secondary" loading={busy} onClick={() => void run(onStop)}>
            Stop
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="border-b border-ink-700 bg-amber-400/5">
      <div className="scrollbar-thin flex items-center gap-1.5 overflow-x-auto px-3 py-2 sm:px-4">
        <span className="flex shrink-0 items-center gap-1.5 pr-1 text-xs font-medium text-amber-200/90">
          <GraduationCap className="size-4" aria-hidden /> Start a round:
        </span>
        {lesson.topics.map((topic) => (
          <button
            key={topic.id}
            type="button"
            disabled={busy}
            onClick={() => void run(() => onStart({ topicId: topic.id }))}
            className="shrink-0 rounded-full border border-ink-600 bg-ink-850 px-3 py-1 text-xs font-medium text-zinc-200 transition-colors hover:border-amber-300/50 hover:text-white disabled:opacity-50"
          >
            {topic.title}
          </button>
        ))}
        <button
          type="button"
          disabled={busy}
          onClick={() => setWriting((open) => !open)}
          aria-expanded={writing}
          className={cn(
            'inline-flex shrink-0 items-center gap-1 rounded-full border border-dashed border-ink-600 px-3 py-1 text-xs font-medium text-zinc-400 transition-colors hover:text-white disabled:opacity-50',
            writing && 'border-amber-300/50 text-white',
          )}
        >
          <Plus className="size-3" aria-hidden /> Your own topic
        </button>
      </div>
      {writing && (
        <form onSubmit={(event) => void startCustom(event)} className="flex gap-2 px-3 pb-2 sm:px-4">
          <input
            autoFocus
            value={custom}
            onChange={(event) => setCustom(event.target.value)}
            maxLength={LESSON_TOPIC_MAX_LENGTH}
            placeholder="What should they talk about?"
            aria-label="Round topic"
            className="min-w-0 flex-1 rounded-lg border border-ink-600 bg-ink-850 px-3 py-1.5 text-sm text-white placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none"
          />
          <Button size="sm" type="submit" loading={busy} disabled={!custom.trim()}>
            Start
          </Button>
        </form>
      )}
    </div>
  );
}
