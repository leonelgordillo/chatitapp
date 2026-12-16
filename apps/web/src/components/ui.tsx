import type { UserSummary } from '@chatit/shared';
import { LoaderCircle, X } from 'lucide-react';
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn, hueOf } from '../lib/format';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const variants: Record<Variant, string> = {
  primary: 'bg-violet-600 text-white hover:bg-violet-500 disabled:bg-violet-600/50',
  secondary: 'bg-ink-700 text-zinc-100 hover:bg-ink-600 disabled:opacity-50',
  ghost: 'text-zinc-300 hover:bg-ink-700 hover:text-white disabled:opacity-50',
  danger: 'bg-rose-600/90 text-white hover:bg-rose-500 disabled:opacity-50',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'sm' | 'md';
  loading?: boolean;
}

export function Button({ variant = 'primary', size = 'md', loading, className, children, disabled, ...props }: ButtonProps) {
  return (
    <button
      {...props}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed',
        size === 'sm' ? 'px-2.5 py-1.5 text-sm' : 'px-4 py-2 text-sm',
        variants[variant],
        className,
      )}
    >
      {loading && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      {...props}
      aria-label={label}
      title={label}
      className={cn(
        'relative inline-flex size-9 items-center justify-center rounded-lg text-zinc-300 transition-colors hover:bg-ink-700 hover:text-white disabled:opacity-40',
        className,
      )}
    >
      {children}
    </button>
  );
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: string;
}

export function Field({ label, error, hint, className, ...props }: FieldProps) {
  const id = useId();
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium text-zinc-300">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={!!error}
        aria-describedby={error || hint ? `${id}-help` : undefined}
        {...props}
        className={cn(
          'rounded-lg border bg-ink-900 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2',
          error ? 'border-rose-500/70 focus:ring-rose-500/40' : 'border-ink-600 focus:border-violet-500 focus:ring-violet-500/30',
        )}
      />
      {(error || hint) && (
        <p id={`${id}-help`} className={cn('text-xs', error ? 'text-rose-400' : 'text-zinc-500')}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function Spinner({ className, label = 'Loading' }: { className?: string; label?: string }) {
  return (
    <div role="status" className={cn('flex items-center justify-center p-8 text-zinc-400', className)}>
      <LoaderCircle className="size-6 animate-spin" aria-hidden />
      <span className="sr-only">{label}</span>
    </div>
  );
}

const avatarSizes = { xs: 'size-6 text-[10px]', sm: 'size-8 text-xs', md: 'size-10 text-sm', lg: 'size-20 text-2xl' };

export function Avatar({ user, size = 'sm', className }: { user: UserSummary; size?: keyof typeof avatarSizes; className?: string }) {
  if (user.avatarUrl) {
    return (
      <img
        src={user.avatarUrl}
        alt=""
        className={cn('shrink-0 rounded-full bg-ink-700 object-cover', avatarSizes[size], className)}
      />
    );
  }
  const hue = hueOf(user.username);
  return (
    <span
      aria-hidden
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full font-semibold uppercase', avatarSizes[size], className)}
      style={{ background: `hsl(${hue} 55% 32%)`, color: `hsl(${hue} 90% 88%)` }}
    >
      {user.username.slice(0, 1)}
    </span>
  );
}

/** Marks an AI character wherever its name appears. */
export function AiBadge({ className }: { className?: string }) {
  return (
    <span
      title="AI character"
      className={cn(
        'inline-flex shrink-0 items-center rounded bg-violet-500/20 px-1 py-px text-[10px] leading-none font-semibold tracking-wide text-violet-200 uppercase',
        className,
      )}
    >
      AI
    </span>
  );
}

/** Marks the present-day guide in lesson rooms: the one voice that knows what happened next. */
export function GuideBadge({ className }: { className?: string }) {
  return (
    <span
      title="AI history guide from the present day"
      className={cn(
        'inline-flex shrink-0 items-center rounded bg-amber-400/15 px-1 py-px text-[10px] leading-none font-semibold tracking-wide text-amber-200 uppercase',
        className,
      )}
    >
      AI · present day
    </span>
  );
}

export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium', className)}>
      {children}
    </span>
  );
}

export function EmptyState({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      {icon && <div className="text-zinc-500">{icon}</div>}
      <h2 className="text-lg font-semibold text-zinc-200">{title}</h2>
      {children && <div className="max-w-sm text-sm text-zinc-400">{children}</div>}
    </div>
  );
}

export function ErrorNotice({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
      {children}
    </div>
  );
}

/** Accessible modal built on the native <dialog> element (focus trap and Esc for free). */
export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => event.target === ref.current && onClose()}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl border border-ink-600 bg-ink-850 p-0 text-zinc-100 shadow-2xl backdrop:bg-black/60"
    >
      {open && (
        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-center justify-between">
            <h2 id={titleId} className="text-lg font-semibold">
              {title}
            </h2>
            <IconButton label="Close" onClick={onClose}>
              <X className="size-4" />
            </IconButton>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
