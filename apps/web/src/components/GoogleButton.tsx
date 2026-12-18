import { cn } from '../lib/format';

/** Why a trip to Google didn't work, as the server reports it in ?google_error=. */
const GOOGLE_ERRORS: Record<string, string> = {
  cancelled: 'Google sign-in was cancelled.',
  expired: 'That Google sign-in timed out or was started in another tab. Try again.',
  failed: "We couldn't sign you in with Google. Try again.",
  unverified: "Your Google account's email address isn't verified, so it can't be used to sign up.",
  email_taken:
    "There's already a Chat It account with that email. Sign in with your password, then connect Google in your profile settings.",
  already_connected: 'That Google account is already connected to another Chat It account.',
};

export function googleErrorMessage(code: string | null): string | null {
  if (!code) return null;
  return GOOGLE_ERRORS[code] ?? GOOGLE_ERRORS.failed!;
}

/** Google's "G" mark, as its sign-in branding guidelines ask for. */
export function GoogleLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={cn('size-4', className)} aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/**
 * Goes to Google by way of the server, as a full page load (the server redirects
 * to Google and back). With `link`, connects Google to the signed-in account.
 */
export function GoogleButton({ next, link, label = 'Continue with Google', className }: { next?: string | null; link?: boolean; label?: string; className?: string }) {
  const params = new URLSearchParams();
  if (link) params.set('link', '1');
  else if (next) params.set('next', next);
  const query = params.toString();
  return (
    <a
      href={`/api/auth/google${query ? `?${query}` : ''}`}
      className={cn(
        'inline-flex items-center justify-center gap-2.5 rounded-lg border border-ink-600 bg-white px-4 py-2 text-sm font-medium text-zinc-900 transition-colors hover:bg-zinc-100',
        className,
      )}
    >
      <GoogleLogo />
      {label}
    </a>
  );
}
