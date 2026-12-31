import type { YouTubeListResponse, YouTubePlaylistItem } from '../../../shared/youtube';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { API } from '../config/api';
import { playlistUrl } from '../config/youtube';
import { useApi } from '../hooks/useApi';
import { useAuth, useRedirectWhenSignedOut } from '../hooks/useAuth';
import Icon from './Icon';
import VideoList from './VideoList';
import ui from '../ui.module.css';
import styles from './PlaylistViewer.module.css';

const PAGE_SIZE = 5;

export default function PlaylistViewer({ playlistId }: { playlistId: string }) {
  const { isAuthenticated } = useAuth();
  const { data, error, loading } = useApi<YouTubeListResponse<YouTubePlaylistItem>>(API.playlist.getById(playlistId));
  const signedOut = useRedirectWhenSignedOut(error);
  const [page, setPage] = useState(1);
  const summary = useRef<HTMLParagraphElement>(null);

  function goToPage(number: number) {
    setPage(number);
    summary.current?.focus({ preventScroll: true });
    summary.current?.scrollIntoView({ block: 'start' });
  }

  if (loading || signedOut) return <p className={ui.status} role="status">Loading playlist…</p>;

  const items = data?.items ?? [];
  const total = data?.pageInfo?.totalResults ?? items.length;
  const pages = Math.ceil(items.length / PAGE_SIZE);
  const start = (page - 1) * PAGE_SIZE;
  const videos = items.slice(start, start + PAGE_SIZE).map(({ snippet }) => ({
    id: snippet?.resourceId?.videoId ?? '',
    title: snippet?.title || 'Unavailable video',
    thumbnails: snippet?.thumbnails,
    channel: snippet?.videoOwnerChannelTitle,
    description: snippet?.description,
  }));

  return (
    <div className={styles.viewer}>
      <Link to="/" className={styles.back}><Icon name="back" /> {isAuthenticated ? 'Your playlists' : 'Back to Pick Me a Few'}</Link>
      {error ? (
        <div className={ui.status}>
          <h1>Couldn’t open this playlist</h1>
          <p role="alert">{error.message}</p>
          <button className={ui.secondary} onClick={() => window.location.reload()}>Try again</button>
        </div>
      ) : (
        <>
          <h1>Playlist{items[0]?.snippet?.channelTitle && ` by ${items[0].snippet.channelTitle}`}</h1>
          <div className={styles.summary}>
            <p ref={summary} tabIndex={-1} aria-live="polite">
              {!items.length ? 'No videos found.' : total === 1 ? '1 video' : `${start + 1}–${start + videos.length} of ${total} videos`}
              {total > items.length && ` · First ${items.length} available here`}
            </p>
            <a href={playlistUrl(playlistId)} target="_blank" rel="noopener noreferrer">View on YouTube <Icon name="external" /></a>
          </div>
          <VideoList videos={videos} start={start + 1} key={page} heading="h2" />
          {pages > 1 && (
            <nav aria-label="Playlist pages" className={styles.pagination}>
              <button disabled={page === 1} onClick={() => goToPage(page - 1)}><Icon name="back" /> Previous</button>
              <label>
                Page
                <select value={page} onChange={event => goToPage(Number(event.target.value))}>
                  {Array.from({ length: pages }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                </select>
                of {pages}
              </label>
              <button disabled={page === pages} onClick={() => goToPage(page + 1)}>Next <Icon name="arrow" /></button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
