import { extractYouTubeId, MESSAGE_MAX_LENGTH, type SendMessageInput, type Upload } from '@chatit/shared';
import { CirclePlay, Film, LoaderCircle, Paperclip, Send, X } from 'lucide-react';
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react';
import { errorMessage, uploadFile } from '../lib/api';
import { cn } from '../lib/format';
import { useToast } from './Toaster';

const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'video/webm', 'video/mp4'];

interface PendingAttachment {
  file: File;
  previewUrl: string;
  progress: number;
  upload: Upload | null;
  controller: AbortController;
}

/** First YouTube link in the text, if any. */
function findYouTubeLink(text: string): string | undefined {
  return text.split(/\s+/).find((word) => extractYouTubeId(word) !== null);
}

interface ComposerProps {
  roomId: string;
  topic: string;
  /** Replaces the default "Message <topic>" placeholder. */
  placeholder?: string;
  onSend: (input: SendMessageInput) => Promise<unknown>;
  onTyping: () => void;
}

export function Composer({ roomId, topic, placeholder, onSend, onTyping }: ComposerProps) {
  const [text, setText] = useState('');
  const [attachment, setAttachment] = useState<PendingAttachment | null>(null);
  const [sending, setSending] = useState(false);
  const [dragging, setDragging] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const toast = useToast();

  // Grow the textarea with its content, up to a limit.
  useEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  // When an attachment is replaced, removed, sent or the room is left: stop its
  // upload if still running and release the preview's object URL (the 2019 app
  // leaked every blob URL it created).
  const previewUrl = attachment?.previewUrl;
  const uploadController = attachment?.controller;
  useEffect(() => {
    if (!previewUrl || !uploadController) return;
    return () => {
      uploadController.abort();
      URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl, uploadController]);

  const clearAttachment = () => {
    setAttachment(null);
    if (fileInput.current) fileInput.current.value = '';
  };

  const attach = (file: File) => {
    if (!ACCEPTED_TYPES.includes(file.type)) {
      toast('You can share PNG, JPEG, GIF and WebP images, and WebM or MP4 videos.', { tone: 'error' });
      return;
    }
    const controller = new AbortController();
    const previewUrl = URL.createObjectURL(file);
    setAttachment({ file, previewUrl, progress: 0, upload: null, controller });

    const update = (patch: Partial<PendingAttachment>) =>
      setAttachment((current) => (current?.controller === controller ? { ...current, ...patch } : current));

    uploadFile(file, { onProgress: (progress) => update({ progress }), signal: controller.signal })
      .then((upload) => update({ upload, progress: 100 }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        toast(errorMessage(error), { tone: 'error' });
        setAttachment((current) => (current?.controller === controller ? null : current));
      });
    textarea.current?.focus();
  };

  const tooLong = text.length > MESSAGE_MAX_LENGTH;
  const uploading = attachment !== null && attachment.upload === null;
  const canSend = !sending && !tooLong && !uploading && (text.trim().length > 0 || attachment?.upload);

  const submit = async () => {
    if (!canSend) return;
    const body = text.trim();
    let input: SendMessageInput;
    if (attachment?.upload) {
      input = { kind: 'attachment', roomId, uploadId: attachment.upload.id, ...(body ? { body } : {}) };
    } else {
      const link = findYouTubeLink(body);
      input = link
        ? { kind: 'youtube', roomId, url: link, ...(body !== link ? { body } : {}) }
        : { kind: 'text', roomId, body };
    }

    setSending(true);
    try {
      await onSend(input);
      // Keep anything typed while the message was in flight.
      setText((current) => (current.trim() === body ? '' : current));
      if (input.kind === 'attachment') {
        setAttachment(null);
        if (fileInput.current) fileInput.current.value = '';
      }
    } catch (error) {
      toast(errorMessage(error), { tone: 'error' });
    } finally {
      setSending(false);
      textarea.current?.focus();
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const file = event.clipboardData.files[0];
    if (file) {
      event.preventDefault();
      attach(file);
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) attach(file);
  };

  const youtubeLink = !attachment && findYouTubeLink(text);
  const isVideo = attachment?.file.type.startsWith('video/');

  return (
    <div
      className="border-t border-ink-700 bg-ink-950 px-4 pt-3 pb-4"
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('Files')) {
          event.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      {attachment && (
        <div className="mb-2 flex items-center gap-3 rounded-xl border border-ink-600 bg-ink-850 p-2">
          <div className="relative size-14 shrink-0 overflow-hidden rounded-lg bg-black">
            {isVideo ? (
              <video src={attachment.previewUrl} muted className="size-full object-cover" />
            ) : (
              <img src={attachment.previewUrl} alt="" className="size-full object-cover" />
            )}
            {isVideo && <Film className="absolute right-1 bottom-1 size-3.5 text-white drop-shadow" aria-hidden />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-zinc-200">{attachment.file.name}</p>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-700">
              <div
                className={cn('h-full rounded-full transition-[width]', attachment.upload ? 'bg-emerald-500' : 'bg-violet-500')}
                style={{ width: `${attachment.progress}%` }}
              />
            </div>
            <p className="mt-1 text-xs text-zinc-500">{attachment.upload ? 'Ready to send' : `Uploading… ${attachment.progress}%`}</p>
          </div>
          <button onClick={clearAttachment} aria-label="Remove attachment" className="rounded-md p-1 text-zinc-400 hover:bg-ink-700 hover:text-white">
            <X className="size-4" />
          </button>
        </div>
      )}

      {youtubeLink && (
        <p className="mb-2 flex items-center gap-1.5 text-xs text-zinc-400">
          <CirclePlay className="size-3.5 text-red-400" aria-hidden />
          This YouTube video will be embedded in the chat.
        </p>
      )}

      <div
        className={cn(
          'flex items-end gap-2 rounded-2xl border bg-ink-900 p-1.5 transition-colors',
          dragging ? 'border-violet-400 bg-violet-500/10' : 'border-ink-600 focus-within:border-violet-500/70',
        )}
      >
        <input
          ref={fileInput}
          type="file"
          accept={ACCEPTED_TYPES.join(',')}
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) attach(file);
          }}
        />
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          aria-label="Attach an image or video"
          title="Attach an image or video"
          className="flex size-9 shrink-0 items-center justify-center rounded-xl text-zinc-400 hover:bg-ink-700 hover:text-white"
        >
          <Paperclip className="size-5" />
        </button>
        <textarea
          ref={textarea}
          rows={1}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            if (event.target.value.trim()) onTyping();
          }}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          placeholder={dragging ? 'Drop to attach' : (placeholder ?? `Message ${topic}`)}
          aria-label="Message"
          className="scrollbar-thin max-h-[200px] min-h-9 flex-1 resize-none bg-transparent px-1 py-2 text-[15px] text-white placeholder:text-zinc-500 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => void submit()}
          disabled={!canSend}
          aria-label="Send message"
          title="Send (Enter)"
          className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-violet-600 text-white transition-colors hover:bg-violet-500 disabled:bg-ink-700 disabled:text-zinc-500"
        >
          {sending ? <LoaderCircle className="size-4 animate-spin" /> : <Send className="size-4" />}
        </button>
      </div>
      <div className="mt-1.5 flex justify-between px-1 text-[11px] text-zinc-500">
        <span className="hidden sm:inline">Enter to send · Shift+Enter for a new line · paste or drop files</span>
        {text.length > MESSAGE_MAX_LENGTH - 500 && (
          <span className={cn('ml-auto', tooLong && 'font-medium text-rose-400')}>
            {text.length}/{MESSAGE_MAX_LENGTH}
          </span>
        )}
      </div>
    </div>
  );
}
