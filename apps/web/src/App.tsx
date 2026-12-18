import { WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useSearchParams } from 'react-router';
import { NavBar } from './components/NavBar';
import { Button, Spinner } from './components/ui';
import { useMe } from './hooks/auth';
import { GoogleWelcomePage, LoginPage, RegisterPage } from './pages/Auth';
import { CreateRoomPage } from './pages/CreateRoom';
import { FriendsPage } from './pages/Friends';
import { LandingPage } from './pages/Landing';
import { NotFoundPage } from './pages/NotFound';
import { ProfilePage } from './pages/Profile';
import { RoomPage } from './pages/Room';
import { RoomsPage } from './pages/Rooms';

/** Only same-site paths, so ?next= can't send people to another site after login. */
function safeNext(next: string | null): string {
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/rooms';
}

function RequireAuth() {
  const me = useMe();
  const location = useLocation();

  if (me.isPending) return <Spinner className="h-full" />;
  if (me.isError) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
        <WifiOff className="size-10 text-zinc-500" aria-hidden />
        <p className="text-zinc-300">Can't reach Chat It right now.</p>
        <Button variant="secondary" onClick={() => void me.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!me.data) {
    const next = location.pathname + location.search;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  return (
    <div className="flex h-full flex-col">
      <NavBar me={me.data} />
      <main className="min-h-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  );
}

function GuestOnly({ children }: { children: ReactNode }) {
  const me = useMe();
  const [params] = useSearchParams();
  if (me.isPending) return <Spinner className="h-full" />;
  if (me.data) return <Navigate to={safeNext(params.get('next'))} replace />;
  return children;
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<GuestOnly><LandingPage /></GuestOnly>} />
      <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
      <Route path="/register" element={<GuestOnly><RegisterPage /></GuestOnly>} />
      <Route path="/welcome/google" element={<GuestOnly><GoogleWelcomePage /></GuestOnly>} />
      <Route element={<RequireAuth />}>
        <Route path="/rooms" element={<RoomsPage />} />
        <Route path="/rooms/new" element={<CreateRoomPage />} />
        <Route path="/r/:roomId" element={<RoomPage />} />
        <Route path="/friends" element={<FriendsPage />} />
        <Route path="/u/:username" element={<ProfilePage />} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
