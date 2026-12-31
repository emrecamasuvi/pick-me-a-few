import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { defaultPlaylistTitle } from '../../../shared/youtube';
import Icon from '../components/Icon';
import Thumbnail from '../components/Thumbnail';
import VideoList, { type Video } from '../components/VideoList';
import { API, ApiError } from '../config/api';
import { checkLibrary, saveMix, type SaveResult } from '../config/save';
import { DEFAULT_MIX_SIZE, playlistUrl, watchUrl, type MixSettings } from '../config/youtube';
import { useApi } from '../hooks/useApi';
import { leaveSignedOut, useAuth, useRedirectWhenSignedOut } from '../hooks/useAuth';
import ui from '../ui.module.css';
import styles from './BlendedPlaylist.module.css';

interface Blend {
  videos: Video[];
  totalVideos: number;
  skippedPlaylists: number;
}

export default function BlendedPlaylist() {
  const { user } = useAuth();
  const { state } = useLocation();
  const settings = state as MixSettings | null;
  const [title, setTitle] = useState(() => settings?.title ?? defaultPlaylistTitle());
  const [seed, setSeed] = useState<number>();
  const { data, error, loading } = useApi<{ blendedPlaylist: Blend }>(API.playlist.blend(), {
    accountId: settings?.accountId ?? user?.id,
    playlistIds: settings?.selectedPlaylistIds ?? [],
    maxVideos: settings?.maxVideos ?? DEFAULT_MIX_SIZE,
    timestamp: seed,
  });
  const signedOut = useRedirectWhenSignedOut(error);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!loading) heading.current?.focus({ preventScroll: true });
  }, [loading]);

  if (loading || signedOut || !user) return <p className={ui.status} role="status">Shuffling your videos…</p>;
  const mix = data?.blendedPlaylist;
  if (error || !mix?.videos.length) {
    return (
      <div className={ui.status}>
        <h1 ref={heading} tabIndex={-1}>Couldn’t make this mix</h1>
        <p role="alert">{error?.message ?? 'Choose your playlists again.'}</p>
        {error?.status === 409 ? <ReopenPlaylists /> : (
          <Link to="/dashboard" state={settings} className={ui.secondary}>Back to playlists</Link>
        )}
      </div>
    );
  }
  const first = mix.videos[0];
  return (
    <div className={styles.results}>
      <article className={styles.feature}>
        <div className={styles.poster}>
          <Thumbnail images={first.thumbnails} featured />
          <span className={styles.play}><Icon name="play" /></span>
        </div>
        <div>
          <p className={styles.eyebrow}>Start here</p>
          <h1 id="first-pick" tabIndex={-1} ref={heading}>{first.title}</h1>
          {first.channel && <p className={styles.channel}>{first.channel}</p>}
          <a className={`${ui.primary} ${styles.watch}`} href={watchUrl(first.id)}
            aria-describedby="first-pick" target="_blank" rel="noopener noreferrer">
            <Icon name="play" /> Watch on YouTube
          </a>
          {first.description && (
            <details className={styles.description}>
              <summary>Video description</summary>
              <p>{first.description}</p>
            </details>
          )}
        </div>
      </article>
      {mix.skippedPlaylists > 0 && (
        <p className={ui.notice} role="status">
          YouTube couldn’t load {mix.skippedPlaylists} of your playlists. We used the rest.
        </p>
      )}
      <MixControls accountId={user.id} name={user.displayName} videos={mix.videos} title={title} setTitle={setTitle}
        settings={settings} shuffle={mix.totalVideos > 1 ? () => setSeed(Date.now()) : undefined} />
    </div>
  );
}

// Refresh the profile as well as the selection after a login change in another tab.
function ReopenPlaylists() {
  return <a href="/dashboard" className={ui.secondary}>Reopen playlists</a>;
}

interface MixControlsProps {
  title: string;
  setTitle: (title: string) => void;
  accountId: string;
  name: string;
  videos: Video[];
  settings: MixSettings | null;
  shuffle?: () => void;
}

function MixControls({ accountId, name, videos, title, setTitle, settings, shuffle }: MixControlsProps) {
  const [panel, setPanel] = useState<'more' | 'save' | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SaveResult | null>(null);
  const remaining = videos.length - 1;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !title.trim()) return;
    setBusy(true);
    try {
      setResult(await saveMix(accountId, title.trim(), videos.map(video => video.id)));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) leaveSignedOut();
      else setResult({ kind: 'failed', message: 'Couldn’t start the save. Open Pick Me a Few over HTTPS or localhost.' });
    } finally {
      setBusy(false);
    }
  }

  async function check(saveId: string) {
    setBusy(true);
    setResult(await checkLibrary(accountId, saveId));
    setBusy(false);
  }

  const canSave = !result || result.kind === 'failed';
  return (
    <>
      <div className={styles.actions}>
        {remaining > 0 && (
          <button aria-controls="more-picks" aria-expanded={panel === 'more'} disabled={busy}
            onClick={() => setPanel(panel === 'more' ? null : 'more')}>
            {remaining} more {remaining === 1 ? 'video' : 'videos'} <Icon name="down" />
          </button>
        )}
        {canSave && (
          <div className={styles.edit}>
            {shuffle && (
              <button onClick={shuffle} disabled={busy}><Icon name="shuffle" /> Shuffle again</button>
            )}
            {!busy && <Link to="/dashboard" state={settings && { ...settings, title }}>Edit mix</Link>}
            <button aria-controls="save-mix" aria-expanded={panel === 'save'} disabled={busy}
              onClick={() => setPanel(panel === 'save' ? null : 'save')}>
              <Icon name="lock" /> Save playlist
            </button>
          </div>
        )}
      </div>
      {canSave ? (
        <div id="save-mix" hidden={panel !== 'save'}>
          <form className={styles.save} onSubmit={save}>
            <label htmlFor="title">Playlist name</label>
            <input id="title" value={title} onChange={event => setTitle(event.target.value)}
              maxLength={150} required disabled={busy} />
            <p>Saves {videos.length === 1 ? 'this video' : `all ${videos.length} videos`} to a new private playlist in {name}’s YouTube account.</p>
            <button className={ui.secondary} type="submit" disabled={busy || !title.trim()}>
              <Icon name="lock" /> {busy ? 'Saving to YouTube…' : 'Save private playlist'}
            </button>
            {result && <p className={ui.notice} role="alert">{result.message}</p>}
          </form>
        </div>
      ) : (
        <div className={styles.outcome}>
          <SaveOutcome result={result} busy={busy} check={check} />
        </div>
      )}
      {remaining > 0 && (
        <div id="more-picks" hidden={panel !== 'more'}>
          {panel === 'more' && <VideoList videos={videos.slice(1)} start={2} heading="h2" />}
        </div>
      )}
    </>
  );
}

interface SaveOutcomeProps {
  result: Exclude<SaveResult, { kind: 'failed' }>;
  busy: boolean;
  check: (saveId: string) => void;
}

function SaveOutcome({ result, busy, check }: SaveOutcomeProps) {
  if (result.kind === 'accountChanged') {
    return <><p role="alert">{result.message}</p><ReopenPlaylists /></>;
  }

  return (
    <>
      <p role="status">{busy ? 'Checking your YouTube library…' : result.message}</p>
      {result.kind === 'unknown' ? (
        <>
          <button className={ui.secondary} disabled={busy} onClick={() => check(result.saveId)}>
            {busy ? 'Checking…' : 'Check library again'}
          </button>
          <a href="https://www.youtube.com/feed/playlists" target="_blank" rel="noopener noreferrer">Open YouTube library</a>
        </>
      ) : (
        <a className={ui.secondary} href={playlistUrl(result.playlistId)} target="_blank" rel="noopener noreferrer">
          Open playlist on YouTube <Icon name="external" />
        </a>
      )}
      <a href="/dashboard">Back to playlists</a>
    </>
  );
}
