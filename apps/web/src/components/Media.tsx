import { youtubeEmbedUrl, youtubeThumbnailUrl, type ChatMessage } from '@chatit/shared';
import { Play } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from '../lib/format';

const URL_PATTERN = /(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?])/g;

/**
 * Turns http(s) URLs in plain text into links. Everything else stays text, so
 * React escapes it. The 2019 app trusted message URLs as iframe sources, which
 * allowed stored XSS.
 */
export function linkify(text: string): ReactNode[] {
  return text.split(URL_PATTERN).map((part, index) =>
    index % 2 === 1 ? (
      <a
        key={index}
        href={part}
        target="_blank"
        rel="noopener noreferrer nofollow ugc"
        className="text-violet-300 underline decoration-violet-300/40 underline-offset-2 hover:decoration-violet-300"
      >
        {part}
      </a>
    ) : (
      part
    ),
  );
}

/**
 * Click-to-load YouTube player: shows the thumbnail until played, so a room
 * full of links doesn't load a dozen players (and their trackers) up front.
 * The embed URL is built from a validated 11-character video ID, never from
 * the user's text.
 */
export function YouTubeEmbed({ videoId, className }: { videoId: string; className?: string }) {
  const [playing, setPlaying] = useState(false);
  const frame = cn('relative aspect-video w-full overflow-hidden rounded-xl bg-black', className);

  if (playing) {
    return (
      <div className={frame}>
        <iframe
          src={youtubeEmbedUrl(videoId)}
          title="YouTube video player"
          className="absolute inset-0 size-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
    );
  }

  return (
    <button type="button" onClick={() => setPlaying(true)} className={cn(frame, 'group block')}>
      <img src={youtubeThumbnailUrl(videoId)} alt="" loading="lazy" className="size-full object-cover opacity-85 transition-opacity group-hover:opacity-100" />
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="flex size-14 items-center justify-center rounded-full bg-red-600 shadow-lg transition-transform group-hover:scale-110">
          <Play className="ml-0.5 size-6 fill-white text-white" aria-hidden />
        </span>
      </span>
      <span className="sr-only">Play YouTube video</span>
    </button>
  );
}

export function MessageBody({ message }: { message: ChatMessage }) {
  const { attachment } = message;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {message.body && <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{linkify(message.body)}</p>}
      {message.kind === 'image' && attachment && (
        <a href={attachment.url} target="_blank" rel="noopener noreferrer" className="block w-fit">
          <img
            src={attachment.url}
            alt="Shared image"
            loading="lazy"
            className="max-h-80 max-w-full rounded-xl border border-ink-700 bg-ink-800 object-contain sm:max-w-md"
          />
        </a>
      )}
      {message.kind === 'video' && attachment && (
        <video
          src={attachment.url}
          controls
          preload="metadata"
          playsInline
          className="max-h-80 max-w-full rounded-xl border border-ink-700 bg-black sm:max-w-md"
        />
      )}
      {message.kind === 'youtube' && message.youtubeId && <YouTubeEmbed videoId={message.youtubeId} className="max-w-md" />}
    </div>
  );
}
