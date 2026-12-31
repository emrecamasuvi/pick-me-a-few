import {
  isPlaylistId,
  type YouTubeListResponse,
  type YouTubePlaylist,
  type YouTubeThumbnails,
} from '../../../shared/youtube';

/** Shown when YouTube has no thumbnail for an item: a plain dark 16:9 tile, inlined so it cannot fail to load. */
export const FALLBACK_THUMBNAIL =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 320 180'%3E%3Crect width='320' height='180' fill='%23272727'/%3E%3Cpath d='M140 65v50l45-25z' fill='%23717171'/%3E%3C/svg%3E";

export const watchUrl = (videoId: string) => `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;

export const playlistUrl = (id: string) => `https://www.youtube.com/playlist?list=${encodeURIComponent(id)}`;

/** Accept a bare playlist ID, a playlist URL or a video shared in the context of a playlist. */
export function playlistIdFrom(input: string): string | null {
  const value = input.trim();
  if (isPlaylistId(value)) return value;

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  if (!/^(?:(?:www|music|m)\.)?youtube\.com$|^youtu\.be$/i.test(url.hostname)) return null;
  const id = url.searchParams.get('list');
  return isPlaylistId(id) ? id : null;
}

export interface Library extends YouTubeListResponse<YouTubePlaylist> {
  accountId: string;
}

export interface MixSettings {
  title?: string;
  selectedPlaylistIds: string[];
  maxVideos: number;
  accountId: string;
}

export const DEFAULT_MIX_SIZE = 5;
export const thumbnail = (images?: YouTubeThumbnails) =>
  images?.medium?.url || images?.high?.url || images?.standard?.url || images?.default?.url ||
  images?.maxres?.url || FALLBACK_THUMBNAIL;
