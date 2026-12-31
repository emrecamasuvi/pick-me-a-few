/** Shared by the browser and API. Never put credentials in the playlist data. */
export const isPlaylistId = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w-]{2,128}$/.test(value);

export const defaultPlaylistTitle = () => `Pick Me a Few · ${new Date().toLocaleDateString()}`;
export const saveDescription = (saveId: string) => `Created with Pick Me a Few · ${saveId}`;

export interface YouTubeThumbnail {
  url: string;
  width?: number;
  height?: number;
}

export type YouTubeThumbnails = Record<string, YouTubeThumbnail>;

export interface YouTubeListResponse<T> {
  items?: T[];
  nextPageToken?: string;
  pageInfo?: { totalResults?: number; resultsPerPage?: number };
}

export interface YouTubePlaylist {
  id: string;
  status?: { privacyStatus?: string };
  snippet?: { title?: string; description?: string; thumbnails?: YouTubeThumbnails; publishedAt?: string };
  contentDetails?: { itemCount?: number };
}

export interface YouTubePlaylistItem {
  id: string;
  snippet?: {
    title?: string;
    description?: string;
    thumbnails?: YouTubeThumbnails;
    position?: number;
    publishedAt?: string;
    channelTitle?: string;
    videoOwnerChannelTitle?: string;
    resourceId?: { kind?: string; videoId?: string };
  };
}
