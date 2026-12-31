import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import Icon from '../components/Icon';
import Thumbnail from '../components/Thumbnail';
import { API } from '../config/api';
import { DEFAULT_MIX_SIZE, type Library, type MixSettings } from '../config/youtube';
import { useApi } from '../hooks/useApi';
import { useAuth, useRedirectWhenSignedOut } from '../hooks/useAuth';
import ui from '../ui.module.css';
import styles from './Dashboard.module.css';

export default function Dashboard() {
  const { user } = useAuth();
  const { data, error, loading } = useApi<Library>(API.auth.playlists());
  const signedOut = useRedirectWhenSignedOut(error);

  if (loading || signedOut) return <p className={ui.status} role="status">Loading your playlists…</p>;
  if (error || !data || data.accountId !== user?.id) {
    return (
      <div className={ui.status}>
        <p role="alert">{error?.message ?? 'Your Google account changed. Reload to see your playlists.'}</p>
        <button className={ui.secondary} onClick={() => window.location.reload()}>Reload</button>
      </div>
    );
  }
  if (!data.items?.length) {
    return (
      <div className={ui.status}>
        <h1>No playlists yet</h1>
        <p>Create a playlist on YouTube and add a few videos, then come back to make a mix.</p>
        <a href="https://www.youtube.com/feed/playlists" className={ui.secondary}>Go to YouTube <Icon name="external" /></a>
        <button onClick={() => window.location.reload()}>Refresh playlists</button>
      </div>
    );
  }
  return <MixBuilder library={data} />;
}

function MixBuilder({ library }: { library: Library }) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const previous = state as MixSettings | null;
  const { items = [], accountId } = library;
  const ids = items.map(item => item.id);
  const editing = previous?.accountId === accountId;
  const [selected, setSelected] = useState(() =>
    editing ? ids.filter(id => previous.selectedPlaylistIds.includes(id)) : ids,
  );
  const [count, setCount] = useState(String(editing ? previous.maxVideos : DEFAULT_MIX_SIZE));
  const all = selected.length === ids.length;

  function makeMix(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // An empty array means "all" to the API. Never send it for a cleared selection.
    if (!selected.length) return;
    const settings: MixSettings = {
      accountId,
      selectedPlaylistIds: selected,
      maxVideos: Number(count),
      title: editing ? previous.title : undefined,
    };
    navigate('/blended-playlist', { state: settings });
  }

  return (
    <form className={ui.workspace} onSubmit={makeMix}>
      <div className={ui.panel}>
        <h1>Skip the scroll</h1>
        <p>We’ll pick videos at random from the selected playlists. Change the limit only if you want to.</p>
        <div className={styles.count}>
          <label htmlFor="count">Video limit</label>
          <input id="count" type="number" inputMode="numeric" min="1" max="50" required
            value={count} onChange={event => setCount(event.target.value)} aria-describedby="range" />
          <span id="range">1–50 videos</span>
        </div>
        <button className={ui.primary} type="submit" disabled={!selected.length}>
          <Icon name="shuffle" /> Pick for me
        </button>
      </div>

      <section aria-labelledby="sources">
        <div className={styles.toolbar}>
          <h2 id="sources">Your playlists</h2>
          <span role="status">{selected.length} of {ids.length} selected</span>
          <button type="button" onClick={() => setSelected(all ? [] : ids)}>
            {all ? 'Clear all' : 'Select all'}
          </button>
        </div>
        {library.nextPageToken && <p>Showing the first 50 playlists in your library.</p>}
        <ul className={styles.sources}>
          {items.map(({ id, snippet, contentDetails }) => {
            const title = snippet?.title || 'Untitled playlist';
            const size = contentDetails?.itemCount;
            return (
              <li key={id}>
                <label>
                  <input type="checkbox" checked={selected.includes(id)}
                    onChange={event => setSelected(event.target.checked
                      ? [...selected, id] : selected.filter(item => item !== id))} />
                  <Thumbnail images={snippet?.thumbnails} />
                  <span>
                    <strong>{title}</strong>
                    {size != null && <small>{size} {size === 1 ? 'video' : 'videos'}</small>}
                  </span>
                </label>
                <Link to={`/playlist/${id}`} target="_blank" rel="noopener" aria-label={`Preview ${title} in a new tab`}>
                  <Icon name="external" />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </form>
  );
}
