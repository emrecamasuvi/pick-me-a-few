import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import googleLogo from '../assets/google.svg';
import Icon from '../components/Icon';
import SampleMix from '../components/SampleMix';
import { API } from '../config/api';
import { playlistIdFrom } from '../config/youtube';
import { useAuth } from '../hooks/useAuth';
import ui from '../ui.module.css';
import styles from './Home.module.css';

export default function Home() {
  const { isAuthenticated, publicPlaylistLookup } = useAuth();
  const [searchParams] = useSearchParams();
  if (isAuthenticated) return <Navigate to="/dashboard" replace />;

  return (
    <>
      <div className={styles.hero}>
        <div className={styles.intro}>
          <h1>
            Can’t decide <br />
            what to <span>watch?<svg viewBox="0 0 200 18" preserveAspectRatio="none" aria-hidden="true">
              <path d="M2 12C46 1 149 -3 196 7Q202 9 197 11C148 6 64 9 6 17Q-1 18 2 12Z" />
            </svg></span>
          </h1>
          <p>We’ll pick a few videos at random from your YouTube playlists. Start with the first one or save the list for later.</p>
          {searchParams.get('error') === 'login_failed' && (
            <p className={ui.notice} role="alert">Google sign-in didn’t finish. Please try again.</p>
          )}
          <a href={API.auth.google()} className={styles.google} rel="nofollow">
            <img src={googleLogo} width="32" height="32" alt="" />
            Sign in with Google
          </a>
          <div className={styles.disclosure}>
            <Icon name="lock" />
            <span>Nothing is saved until you say so.</span>
          </div>
        </div>
        <SampleMix />
      </div>
      {publicPlaylistLookup && <PublicPlaylist />}
    </>
  );
}

function PublicPlaylist() {
  const [invalid, setInvalid] = useState(false);
  const navigate = useNavigate();

  function openPlaylist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get('playlist');
    const id = playlistIdFrom(String(value));
    if (!id) {
      setInvalid(true);
      event.currentTarget.querySelector('input')?.focus();
      return;
    }
    navigate(`/playlist/${id}`);
  }

  return (
    <form onSubmit={openPlaylist} className={styles.lookup}>
      <div>
        <h2><label htmlFor="playlist">Open a public playlist</label></h2>
        <p>View videos without signing in.</p>
      </div>
      <div>
        <div className={styles.field}>
          <Icon name="link" />
          <input id="playlist" type="text" name="playlist" required autoCapitalize="none" spellCheck={false}
            placeholder="Paste a playlist link or ID" onChange={() => setInvalid(false)}
            aria-invalid={invalid} aria-describedby={invalid ? 'playlist-error' : undefined} />
          <button type="submit">View playlist <Icon name="arrow" /></button>
        </div>
        {invalid && <p className={ui.notice} role="alert" id="playlist-error">Enter a playlist ID or a YouTube link containing “list=”.</p>}
      </div>
    </form>
  );
}
