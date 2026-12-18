import { googleSignupSchema, loginSchema, registerSchema } from '@chatit/shared';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { GoogleButton, googleErrorMessage } from '../components/GoogleButton';
import { Button, ErrorNotice, Field, Spinner } from '../components/ui';
import { useAuthProviders, useFinishGoogleSignup, useLogin, usePendingGoogleSignup, useRegister } from '../hooks/auth';
import { useDocumentTitle } from '../hooks/queries';
import { errorMessage } from '../lib/api';
import { issuesByField } from '../lib/format';

function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer: ReactNode }) {
  return (
    <div className="flex min-h-full flex-col items-center justify-center bg-[radial-gradient(ellipse_at_top,var(--color-violet-950)_0%,transparent_55%)] px-4 py-12">
      <Link to="/" className="mb-8 flex items-center gap-2 text-lg font-bold tracking-tight">
        <img src="/favicon.png" alt="" className="size-9" /> Chat It
      </Link>
      <div className="w-full max-w-sm rounded-2xl border border-ink-700 bg-ink-900/80 p-6 shadow-2xl">
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="mt-1 text-sm text-zinc-400">{subtitle}</p>
        <div className="mt-6">{children}</div>
      </div>
      <p className="mt-6 text-sm text-zinc-400">{footer}</p>
    </div>
  );
}

/** "Continue with Google" and an "or" line, when the server offers Google sign-in. */
function GoogleOption() {
  const providers = useAuthProviders();
  const [params] = useSearchParams();
  if (!providers.data?.google) return null;
  return (
    <>
      <GoogleButton next={params.get('next')} className="w-full" />
      <div className="my-5 flex items-center gap-3 text-xs text-zinc-500" aria-hidden>
        <span className="h-px flex-1 bg-ink-700" />
        or
        <span className="h-px flex-1 bg-ink-700" />
      </div>
    </>
  );
}

/** A message when Google sent the person back with an error. */
function useGoogleError() {
  const [params] = useSearchParams();
  return googleErrorMessage(params.get('google_error'));
}

function AgeCheckbox({ checked, onChange, error }: { checked: boolean; onChange: (checked: boolean) => void; error?: string }) {
  return (
    <div>
      <label className="flex cursor-pointer items-center gap-2.5 text-sm text-zinc-300">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={!!error}
          aria-describedby={error ? 'confirm-age-error' : undefined}
          className="size-4 accent-violet-500"
        />
        I'm 13 or older
      </label>
      {error && (
        <p id="confirm-age-error" className="mt-1 text-xs text-rose-400">
          {error}
        </p>
      )}
    </div>
  );
}

export function LoginPage() {
  useDocumentTitle('Sign in');
  const login = useLogin();
  const googleError = useGoogleError();
  const { search } = useLocation();
  const [form, setForm] = useState({ username: '', password: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = loginSchema.safeParse(form);
    if (!parsed.success) return setErrors(issuesByField(parsed.error.issues));
    setErrors({});
    login.mutate(parsed.data);
  };

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to jump back into your rooms."
      footer={
        <>
          New here?{' '}
          <Link to={`/register${search}`} className="font-medium text-violet-300 hover:text-violet-200">
            Create an account
          </Link>
        </>
      }
    >
      {googleError && !login.error && (
        <div className="mb-4">
          <ErrorNotice>{googleError}</ErrorNotice>
        </div>
      )}
      <GoogleOption />
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {login.error && <ErrorNotice>{errorMessage(login.error)}</ErrorNotice>}
        <Field
          label="Username"
          autoComplete="username"
          autoFocus
          value={form.username}
          onChange={(e) => setForm({ ...form, username: e.target.value })}
          error={errors.username}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="current-password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          error={errors.password}
        />
        <Button type="submit" loading={login.isPending} className="mt-2">
          Sign in
        </Button>
      </form>
    </AuthShell>
  );
}

export function RegisterPage() {
  useDocumentTitle('Create an account');
  const register = useRegister();
  const { search } = useLocation();
  const [form, setForm] = useState({ username: '', email: '', password: '', confirmAge: false });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = registerSchema.safeParse(form);
    if (!parsed.success) return setErrors(issuesByField(parsed.error.issues));
    setErrors({});
    register.mutate(parsed.data);
  };

  return (
    <AuthShell
      title="Create your account"
      subtitle="Pick a username. It's how people find and invite you."
      footer={
        <>
          Already have an account?{' '}
          <Link to={`/login${search}`} className="font-medium text-violet-300 hover:text-violet-200">
            Sign in
          </Link>
        </>
      }
    >
      <GoogleOption />
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {register.error && <ErrorNotice>{errorMessage(register.error)}</ErrorNotice>}
        <Field
          label="Username"
          autoComplete="username"
          autoFocus
          value={form.username}
          onChange={(e) => setForm({ ...form, username: e.target.value })}
          error={errors.username}
          hint="3–24 letters, numbers, _ or -"
        />
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          error={errors.email}
          hint="Never shown to other people."
        />
        <Field
          label="Password"
          type="password"
          autoComplete="new-password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          error={errors.password}
          hint="At least 8 characters."
        />
        <AgeCheckbox
          checked={form.confirmAge}
          onChange={(confirmAge) => setForm({ ...form, confirmAge })}
          error={errors.confirmAge}
        />
        <Button type="submit" loading={register.isPending} className="mt-2">
          Create account
        </Button>
      </form>
    </AuthShell>
  );
}

/** After Google: new people pick a username and confirm their age before the account is made. */
export function GoogleWelcomePage() {
  useDocumentTitle('Finish signing up');
  const pending = usePendingGoogleSignup();
  const finish = useFinishGoogleSignup();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ username: '', confirmAge: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const suggested = pending.data?.suggestedUsername;

  useEffect(() => {
    if (suggested) setForm((current) => (current.username ? current : { ...current, username: suggested }));
  }, [suggested]);

  if (pending.isPending) return <Spinner className="h-full" />;
  if (pending.isError) {
    return (
      <AuthShell
        title="Let's try that again"
        subtitle={errorMessage(pending.error)}
        footer={
          <Link to="/login" className="font-medium text-violet-300 hover:text-violet-200">
            Back to sign in
          </Link>
        }
      >
        <GoogleButton next={params.get('next')} className="w-full" />
      </AuthShell>
    );
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = googleSignupSchema.safeParse(form);
    if (!parsed.success) return setErrors(issuesByField(parsed.error.issues));
    setErrors({});
    finish.mutate(parsed.data);
  };

  return (
    <AuthShell
      title="Almost there"
      subtitle={`Signing up with Google as ${pending.data.email}. Pick a username: it's how people find and invite you.`}
      footer={
        <Link to="/login" className="font-medium text-violet-300 hover:text-violet-200">
          Cancel
        </Link>
      }
    >
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {finish.error && <ErrorNotice>{errorMessage(finish.error)}</ErrorNotice>}
        <Field
          label="Username"
          autoComplete="username"
          autoFocus
          value={form.username}
          onChange={(e) => setForm({ ...form, username: e.target.value })}
          error={errors.username}
          hint="3–24 letters, numbers, _ or -"
        />
        <AgeCheckbox
          checked={form.confirmAge}
          onChange={(confirmAge) => setForm({ ...form, confirmAge })}
          error={errors.confirmAge}
        />
        <Button type="submit" loading={finish.isPending} className="mt-2">
          Create account
        </Button>
      </form>
    </AuthShell>
  );
}
