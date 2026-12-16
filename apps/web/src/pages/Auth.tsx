import { loginSchema, registerSchema } from '@chatit/shared';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { Button, ErrorNotice, Field } from '../components/ui';
import { useLogin, useRegister } from '../hooks/auth';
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

export function LoginPage() {
  useDocumentTitle('Sign in');
  const login = useLogin();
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
        <div>
          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-zinc-300">
            <input
              type="checkbox"
              checked={form.confirmAge}
              onChange={(e) => setForm({ ...form, confirmAge: e.target.checked })}
              aria-invalid={!!errors.confirmAge}
              aria-describedby={errors.confirmAge ? 'confirm-age-error' : undefined}
              className="size-4 accent-violet-500"
            />
            I'm 13 or older
          </label>
          {errors.confirmAge && (
            <p id="confirm-age-error" className="mt-1 text-xs text-rose-400">
              {errors.confirmAge}
            </p>
          )}
        </div>
        <Button type="submit" loading={register.isPending} className="mt-2">
          Create account
        </Button>
      </form>
    </AuthShell>
  );
}
