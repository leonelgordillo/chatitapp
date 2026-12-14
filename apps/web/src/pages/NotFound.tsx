import { Link } from 'react-router';
import { useDocumentTitle } from '../hooks/queries';

export function NotFoundPage() {
  useDocumentTitle('Not found');
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-6xl font-extrabold text-violet-400">404</p>
      <h1 className="text-xl font-semibold">This page doesn't exist</h1>
      <Link to="/" className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-500">
        Go home
      </Link>
    </div>
  );
}
