import { isPlaylistId, saveDescription } from '../../../shared/youtube';
import { ApiError, API, apiFetch, postJson } from './api';
import type { Library } from './youtube';

export type SaveResult =
  | { kind: 'saved' | 'partial'; playlistId: string; message: string }
  | { kind: 'unknown'; saveId: string; message: string }
  | { kind: 'failed'; message: string }
  | { kind: 'accountChanged'; message: string };

interface CreatedPlaylist {
  playlist: { id: string };
  addedVideos: number;
  skippedVideoIds: string[];
}

function unknown(saveId: string, reason = 'We couldn’t confirm the save. It may still be processing.'): SaveResult {
  return {
    kind: 'unknown',
    saveId,
    message: `${reason} Check the original account’s YouTube library before creating another mix.`,
  };
}

/** A lost response can arrive while the server is still adding videos. Never repeat the write. */
export async function checkLibrary(accountId: string, saveId: string): Promise<SaveResult> {
  try {
    const library = await apiFetch<Library>(API.auth.playlists());
    if (library.accountId !== accountId) {
      return unknown(saveId, 'Your Google account changed. We couldn’t check this save.');
    }
    const matches = library.items?.filter(item => item.snippet?.description === saveDescription(saveId));
    if (matches?.length === 1 && isPlaylistId(matches[0].id)) {
      return {
        kind: 'partial',
        playlistId: matches[0].id,
        message: 'We found your playlist. Some videos may still be missing. Open it on YouTube to check.',
      };
    }
  } catch (error) {
    // A failed lookup is not evidence that the write failed.
    if (error instanceof ApiError && error.status === 401) {
      return unknown(saveId, 'Your session expired before we could check this save.');
    }
    return unknown(saveId, 'We couldn’t reach your library.');
  }
  return unknown(saveId, 'We couldn’t identify a single matching playlist yet.');
}

export async function saveMix(accountId: string, title: string, videoIds: string[]): Promise<SaveResult> {
  const saveId = crypto.randomUUID();
  try {
    const result = await postJson<CreatedPlaylist>(API.playlist.create(), { accountId, title, videoIds, saveId });
    if (!isPlaylistId(result.playlist?.id) || !Array.isArray(result.skippedVideoIds) ||
      result.addedVideos + result.skippedVideoIds.length !== videoIds.length) {
      return checkLibrary(accountId, saveId);
    }
    const skipped = result.skippedVideoIds.length;
    return {
      kind: 'saved',
      playlistId: result.playlist.id,
      message: `Saved “${title}” as a private playlist.${skipped ? ` Skipped ${skipped} unavailable ${skipped === 1 ? 'video' : 'videos'}.` : ''}`,
    };
  } catch (error) {
    if (error instanceof ApiError) {
      const body = error.body as { playlist?: { id?: string }; outcomeUnknown?: boolean; accountChanged?: boolean } | null;
      if (isPlaylistId(body?.playlist?.id)) return { kind: 'partial', playlistId: body.playlist.id, message: error.message };
      // The API already checked for this marker. Let the user check again after a delay.
      if (body?.outcomeUnknown) return unknown(saveId);
      if (error.status === 409 && body?.accountChanged) return { kind: 'accountChanged', message: error.message };
      // A timeout or a proxy's generic error page can conceal a completed write.
      if (error.status >= 400 && error.status < 500 && error.status !== 408 && body) {
        if (error.status === 401) throw error;
        return { kind: 'failed', message: error.message };
      }
    }
    return checkLibrary(accountId, saveId);
  }
}
