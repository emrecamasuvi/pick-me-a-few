import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { API, postJson } from '../config/api';
import { DEFAULT_MIX_SIZE } from '../config/youtube';
import Icon from './Icon';
import ui from '../ui.module.css';
import styles from './Header.module.css';

export default function Header({ isAuthenticated }: { isAuthenticated: boolean }) {
  const guide = useRef<HTMLDialogElement>(null);
  const [logoutFailed, setLogoutFailed] = useState(false);

  async function signOut() {
    try {
      await postJson(API.auth.logout(), {});
      window.location.replace('/');
    } catch {
      setLogoutFailed(true);
    }
  }

  return (
    <header className={styles.header}>
      <Link to="/" className={styles.logo} aria-label="Pick Me a Few home">
        <img src="/favicon.svg" width="42" height="35" alt="" />
        Pick Me a Few
      </Link>
      <nav className={styles.actions}>
        <button type="button" className={styles.help} onClick={() => guide.current?.showModal()}
          aria-label="How it works" aria-haspopup="dialog">
          <span>How it works</span>
          <Icon name="help" />
        </button>
        {isAuthenticated ? (
          <button type="button" className={styles.account} onClick={signOut}>
            {logoutFailed ? 'Sign out failed. Retry' : 'Sign out'}
          </button>
        ) : (
          <a href={API.auth.google()} className={styles.account} rel="nofollow">
            Sign in <Icon name="external" />
          </a>
        )}
      </nav>

      <dialog className={styles.guide} ref={guide} aria-labelledby="guide-title">
        <div>
          <h2 id="guide-title">How it works</h2>
          <button type="button" onClick={() => guide.current?.close()} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <ol>
          <li><strong>Sign in with Google.</strong> We’ll select up to 50 of your YouTube playlists for you.</li>
          <li><strong>Choose “Pick for me”.</strong> You’ll get up to {DEFAULT_MIX_SIZE} random videos, with no duplicates. You can change the limit or leave out playlists.</li>
          <li><strong>Watch on YouTube.</strong> Open the first pick in a new tab. The rest will be here when you get back.</li>
        </ol>
        <p>Google asks for permission to manage your YouTube account so you can save your picks. Your original playlists stay as they are.</p>
        <button className={ui.primary} onClick={() => guide.current?.close()}>Got it</button>
      </dialog>
    </header>
  );
}
