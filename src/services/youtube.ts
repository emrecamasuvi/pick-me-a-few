import {
  isPlaylistId,
  type YouTubeListResponse,
  type YouTubePlaylist,
  type YouTubePlaylistItem,
  type YouTubeThumbnails,
} from '../../shared/youtube.ts';

const API_BASE = 'https://www.googleapis.com/youtube/v3';
const REQUEST_TIMEOUT_MS = 10_000;
/** The most the YouTube API returns per page. */
const PAGE_SIZE = '50';

/**
 * A failed YouTube call. `message` is Google's wording and is for the server
 * log only: what a client gets to read is decided in middleware/errors.ts.
 */
export class YouTubeApiError extends Error {
  readonly status: number;
  /** Google's machine-readable cause, such as `quotaExceeded` or `videoNotFound`. */
  readonly reason: string | undefined;

  constructor(message: string, status: number, options: { reason?: string | undefined; cause?: unknown } = {}) {
    super(message, { cause: options.cause });
    this.name = 'YouTubeApiError';
    this.status = status;
    this.reason = options.reason;
  }
}

/**
 * Whether Google rejected the access token itself. YouTube also answers 401
 * for a perfectly valid token whose Google account has no YouTube channel.
 */
export const isRejectedToken = (error: unknown): error is YouTubeApiError =>
  error instanceof YouTubeApiError && error.status === 401 && error.reason !== 'youtubeSignupRequired';

const REASON = /^[A-Za-z][\w.]{0,63}$/;

/** Message and reason code of a Google error body, trusting neither to have the documented shape. */
function readGoogleError(payload: unknown): { message?: string; reason?: string } {
  const error = (payload as { error?: unknown } | null)?.error;
  if (typeof error !== 'object' || error === null) return {};

  const { message, errors } = error as { message?: unknown; errors?: unknown };
  const reason: unknown = Array.isArray(errors) ? (errors[0] as { reason?: unknown } | null)?.reason : undefined;
  return {
    ...(typeof message === 'string' && { message }),
    ...(typeof reason === 'string' && REASON.test(reason) && { reason }),
  };
}

/** A signed-in user's OAuth token, or the server's API key for public data. */
export type YouTubeCredentials = { accessToken: string } | { apiKey: string };

/** A playlist item reduced to what the blend UI needs. */
export interface PlaylistVideo {
  id: string;
  title: string;
  description: string;
  thumbnails: YouTubeThumbnails;
  playlistId: string;
  channel?: string;
  position: number | undefined;
  publishedAt: string | undefined;
}

interface YouTubeRequest {
  credentials: YouTubeCredentials;
  query: Record<string, string>;
  /** Sent as JSON; its presence makes the request a POST. */
  body?: unknown;
}

const isTimeout = (error: unknown) => error instanceof Error && error.name === 'TimeoutError';

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

async function youtubeRequest<T>(resource: string, { credentials, query, body }: YouTubeRequest): Promise<T> {
  const url = new URL(`${API_BASE}/${resource}`);
  url.search = new URLSearchParams(query).toString();

  const headers = new Headers({ Accept: 'application/json' });
  if ('accessToken' in credentials) {
    headers.set('Authorization', `Bearer ${credentials.accessToken}`);
  } else {
    // A header, not `?key=`, so the key cannot end up in a logged or echoed URL.
    headers.set('X-Goog-Api-Key', credentials.apiKey);
  }
  if (body !== undefined) headers.set('Content-Type', 'application/json');

  let response: Response;
  let text: string;
  try {
    response = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    // Read inside the try: the timeout also covers a body that stalls after the headers arrived.
    text = await response.text();
  } catch (cause) {
    throw isTimeout(cause)
      ? new YouTubeApiError('Request to the YouTube API timed out', 504, { cause })
      : new YouTubeApiError('Could not reach the YouTube API', 502, { cause });
  }

  // Error responses are JSON too, but a proxy or outage page might not be.
  const payload = parseJson(text);
  if (!response.ok) {
    const { message, reason } = readGoogleError(payload);
    // Our clients should see a gateway error, not YouTube's own 5xx.
    const status = response.status >= 500 ? 502 : response.status;
    throw new YouTubeApiError(message || `YouTube API returned status ${response.status}`, status, { reason });
  }
  if (payload === null) {
    throw new YouTubeApiError('YouTube API returned an unreadable response', 502);
  }
  return payload as T;
}

/** The signed-in user's own playlists (first page: up to 50). */
export function listMyPlaylists(accessToken: string): Promise<YouTubeListResponse<YouTubePlaylist>> {
  return youtubeRequest('playlists', {
    credentials: { accessToken },
    query: { part: 'snippet,contentDetails,status', mine: 'true', maxResults: PAGE_SIZE },
  });
}

/** The items of one playlist (first page: up to 50). */
export function listPlaylistItems(
  playlistId: string,
  credentials: YouTubeCredentials,
): Promise<YouTubeListResponse<YouTubePlaylistItem>> {
  return youtubeRequest('playlistItems', {
    credentials,
    query: { part: 'snippet', playlistId, maxResults: PAGE_SIZE },
  });
}

/** YouTube keeps removed videos in playlists as placeholders with these titles and no thumbnails. */
const UNAVAILABLE_TITLES = new Set(['Private video', 'Deleted video']);

/** The playable videos of one playlist. */
export async function listPlaylistVideos(playlistId: string, accessToken: string): Promise<PlaylistVideo[]> {
  const { items = [] } = await listPlaylistItems(playlistId, { accessToken });

  return items.flatMap(({ snippet }) => {
    const videoId = snippet?.resourceId?.videoId;
    const title = snippet?.title;
    const thumbnails = snippet?.thumbnails;
    if (!videoId || !title || UNAVAILABLE_TITLES.has(title)) return [];
    if (!thumbnails || Object.keys(thumbnails).length === 0) return [];

    return [
      {
        id: videoId,
        title,
        description: snippet.description ?? '',
        thumbnails,
        playlistId,
        ...(snippet.videoOwnerChannelTitle && { channel: snippet.videoOwnerChannelTitle }),
        position: snippet.position,
        publishedAt: snippet.publishedAt,
      },
    ];
  });
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isValidPlaylist = (value: unknown): value is YouTubePlaylist =>
  isRecord(value) && isPlaylistId(value.id);

function isConfirmedPlaylistItem(value: unknown, playlistId: string, videoId: string): boolean {
  if (!isRecord(value) || typeof value.id !== 'string' || value.id.trim() === '') return false;
  if (value.snippet === undefined) return true;
  if (!isRecord(value.snippet)) return false;
  if (value.snippet.playlistId !== undefined && value.snippet.playlistId !== playlistId) return false;

  const { resourceId } = value.snippet;
  if (resourceId === undefined) return true;
  if (!isRecord(resourceId)) return false;
  return resourceId.videoId === undefined || resourceId.videoId === videoId;
}

export async function createPlaylist(
  accessToken: string,
  { title, description }: { title: string; description: string },
): Promise<YouTubePlaylist> {
  const playlist = await youtubeRequest<unknown>('playlists', {
    credentials: { accessToken },
    query: { part: 'snippet,status' },
    body: {
      snippet: { title, description, defaultLanguage: 'en' },
      // The user decides later whether to share it.
      status: { privacyStatus: 'private' },
    },
  });
  if (!isValidPlaylist(playlist)) {
    throw new YouTubeApiError('YouTube API returned a playlist without a valid ID', 502);
  }
  return playlist;
}

export async function addVideoToPlaylist(accessToken: string, playlistId: string, videoId: string): Promise<void> {
  const item = await youtubeRequest<unknown>('playlistItems', {
    credentials: { accessToken },
    query: { part: 'snippet' },
    body: { snippet: { playlistId, resourceId: { kind: 'youtube#video', videoId } } },
  });
  if (!isConfirmedPlaylistItem(item, playlistId, videoId)) {
    throw new YouTubeApiError('YouTube API did not confirm adding the video', 502);
  }
}
