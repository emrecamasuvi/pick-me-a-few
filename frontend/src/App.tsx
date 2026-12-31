import './App.css'
import ui from './ui.module.css'
import { BrowserRouter as Router, Routes, Route, Navigate, Outlet, useLocation, useParams } from 'react-router'
import Home from './pages/Home'
import Dashboard from './pages/Dashboard'
import BlendedPlaylist from './pages/BlendedPlaylist'
import Layout from './components/Layout'
import PlaylistViewer from './components/PlaylistViewer'
import { useAuth } from './hooks/useAuth'

function App() {
  return (
    <Router>
      <div className={ui.app}>
        <Routes>
          <Route path="/" element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="playlist/:id" element={<PlaylistViewerRoute />} />
            <Route element={<SignedInOnly />}>
              <Route path="dashboard" element={<Dashboard />} />
              <Route path="blended-playlist" element={<BlendedPlaylistRoute />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </div>
    </Router>
  )
}

// Pages that only make requests a signed-out visitor would get a 401 for.
function SignedInOnly() {
  const auth = useAuth();
  return auth.isAuthenticated ? <Outlet context={auth} /> : <Navigate to="/" replace />;
}

// Keyed by history entry, so what one mix left behind (saved, failed) never sticks to the next.
function BlendedPlaylistRoute() {
  const { key, state } = useLocation();
  const { user } = useAuth();
  // A reload refreshes the profile but retains the old tab's history state.
  if (state?.accountId && state.accountId !== user?.id) {
    return <Navigate to="/dashboard" replace state={null} />;
  }
  return <BlendedPlaylist key={key} />;
}

// Wrapper component to get the playlist ID from URL params
function PlaylistViewerRoute() {
  const { id } = useParams<{ id: string }>();
  // Keyed so paging starts over when the route moves to another playlist.
  return id ? <PlaylistViewer key={id} playlistId={id} /> : null;
}

export default App
