import { Outlet } from 'react-router';
import Header from './Header';
import { API } from '../config/api';
import { useApi } from '../hooks/useApi';
import type { AuthState, User } from '../hooks/useAuth';
import ui from '../ui.module.css';

export default function Layout() {
  const { data, error, loading } = useApi<{ user: User }>(API.auth.profile());
  if (loading) return <main className={ui.status} aria-live="polite">Loading Pick Me a Few…</main>;

  // Don't confuse an unavailable profile service with a signed-out visitor.
  if (error && error.status !== 401) {
    return (
      <main className={ui.status}>
        <p role="alert">{error.message}</p>
        <button className={ui.secondary} onClick={() => window.location.reload()}>Try again</button>
      </main>
    );
  }

  const user = data?.user ?? null;
  const guest = error?.body;
  const publicPlaylistLookup =
    typeof guest === 'object' && guest !== null && 'publicPlaylistLookup' in guest && guest.publicPlaylistLookup === true;
  const auth: AuthState = { user, isAuthenticated: user !== null, publicPlaylistLookup };
  return (
    <>
      <Header isAuthenticated={auth.isAuthenticated} />
      <main><Outlet context={auth} /></main>
    </>
  );
}
