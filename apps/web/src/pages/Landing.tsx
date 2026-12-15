import { CirclePlay, ImagePlus, Lock, MessagesSquare, UserPlus } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useDocumentTitle } from '../hooks/queries';

const features: { icon: ReactNode; title: string; text: string }[] = [
  {
    icon: <MessagesSquare className="size-5" />,
    title: 'Instant rooms',
    text: 'Start a room on any topic and talk in realtime, with typing indicators and who-is-here.',
  },
  {
    icon: <ImagePlus className="size-5" />,
    title: 'Images & clips',
    text: 'Paste, drop or attach PNG, JPEG, GIF, WebP, WebM and MP4 files.',
  },
  {
    icon: <CirclePlay className="size-5" />,
    title: 'Watch parties',
    text: 'Pin a YouTube video to a room, or paste links that play right in the chat.',
  },
  {
    icon: <Lock className="size-5" />,
    title: 'Private rooms',
    text: 'Lock a room with a password, and invite friends straight in.',
  },
];

export function LandingPage() {
  useDocumentTitle(undefined);
  return (
    <div className="min-h-full bg-[radial-gradient(ellipse_at_top,var(--color-violet-950)_0%,transparent_60%)]">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <span className="flex items-center gap-2 text-lg font-bold tracking-tight">
          <img src="/favicon.png" alt="" className="size-8" /> Chat It
        </span>
        <nav className="flex items-center gap-2">
          <Link to="/login" className="rounded-lg px-3 py-2 text-sm font-medium text-zinc-300 hover:bg-ink-800 hover:text-white">
            Sign in
          </Link>
          <Link to="/register" className="rounded-lg bg-violet-600 px-3 py-2 text-sm font-medium text-white hover:bg-violet-500">
            Get started
          </Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto max-w-3xl px-6 pt-14 pb-14 text-center sm:pt-24">
          <h1 className="text-4xl font-extrabold tracking-tight text-balance sm:text-6xl">
            Rooms for talking, sharing and <span className="text-violet-400">watching together</span>.
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-lg text-pretty text-zinc-400">
            Spin up a room in seconds. Chat in realtime, drop in images and clips, and turn any YouTube link into a
            watch party.
          </p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <Link
              to="/register"
              className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-3 font-semibold text-white shadow-lg shadow-violet-900/40 hover:bg-violet-500"
            >
              <UserPlus className="size-5" aria-hidden /> Create an account
            </Link>
            <Link to="/login" className="rounded-xl border border-ink-600 px-5 py-3 font-semibold text-zinc-200 hover:bg-ink-800">
              I have an account
            </Link>
          </div>
        </section>

        <section className="mx-auto grid max-w-5xl gap-4 px-6 pb-20 sm:grid-cols-2 lg:grid-cols-4" aria-label="Features">
          {features.map((feature) => (
            <div key={feature.title} className="rounded-2xl border border-ink-700 bg-ink-900/70 p-5">
              <div className="flex size-10 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300">{feature.icon}</div>
              <h2 className="mt-4 font-semibold">{feature.title}</h2>
              <p className="mt-1.5 text-sm text-zinc-400">{feature.text}</p>
            </div>
          ))}
        </section>
      </main>

      <footer className="pb-8 text-center text-xs text-zinc-600">Chat It · first built in 2019, rebuilt in 2026</footer>
    </div>
  );
}
