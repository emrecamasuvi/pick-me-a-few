import { isPlaylistId } from '../../shared/youtube.ts';
import type { Request, RequestHandler, Response } from 'express';
import { requireUser } from '../middleware/auth.ts';
import { describeYouTubeError, HttpError } from '../middleware/errors.ts';
import {
  listMyPlaylists,
  listPlaylistItems,
  isRejectedToken,
  listPlaylistVideos,
  YouTubeApiError,
  type PlaylistVideo,
} from '../services/youtube.ts';
import { shuffle } from '../utils/arrayUtils.ts';
import { mapSettled } from '../utils/async.ts';
import { bodyFields, parseIdList } from '../utils/validation.ts';

const DEFAULT_BLEND_SIZE = 20;
const MAX_BLEND_SIZE = 50;
const MAX_BLEND_PLAYLISTS = 50;
/** Playlists fetched from YouTube at the same time while blending. */
const PLAYLIST_FETCH_CONCURRENCY = 5;

/**
 * How YouTube says "no such playlist for you" besides a plain 404: `invalid`
 * for some IDs that do not exist, `playlistItemsNotAccessible` for private ones.
 */
const NOT_FOUND_REASONS = new Set(['invalid', 'playlistItemsNotAccessible']);

const isUsedUpQuota = (error: unknown) =>
  error instanceof YouTubeApiError && describeYouTubeError(error).status === 429;

/**
 * The items of one playlist. Signed-in users read with their own token, which
 * also covers their private playlists; everyone else goes through the server's
 * API key and therefore only sees public ones.
 * @route GET /api/playlist/:id
 */
export const getPlaylistById =
  (youtubeApiKey: string | undefined): RequestHandler =>
  async (req, res) => {
    const playlistId = req.params.id;
    if (!isPlaylistId(playlistId)) {
      throw new HttpError(400, 'Invalid playlist ID');
    }

    if (req.isAuthenticated() && req.user) {
      res.locals.reserveQuota(1);
      const playlist = await listPlaylistItems(playlistId, { accessToken: req.user.accessToken });
      res.json({ success: true, ...playlist });
      return;
    }

    if (!youtubeApiKey) {
      throw new HttpError(503, 'Sign in to view playlists: public lookup is not configured on this server');
    }

    res.locals.reserveQuota(1);
    try {
      const playlist = await listPlaylistItems(playlistId, { apiKey: youtubeApiKey });
      res.json({ success: true, ...playlist });
    } catch (error) {
      if (!(error instanceof YouTubeApiError)) throw error;
      if (error.status === 404 || (error.reason && NOT_FOUND_REASONS.has(error.reason))) {
        throw new HttpError(404, 'Playlist not found, or it is private', { cause: error });
      }
      if (error.status === 504) {
        throw new HttpError(504, 'YouTube took too long to answer. Please try again.', { cause: error });
      }
      // Anything else is about the server's own key (invalid, restricted, out of
      // quota). Visitors have no business knowing which; the operator reads it in the log.
      throw new HttpError(502, 'Playlist lookup is unavailable right now', { cause: error });
    }
  };

function parseBlendRequest(body: unknown, userId: string) {
  const { playlistIds = [], maxVideos = DEFAULT_BLEND_SIZE, timestamp, accountId } = bodyFields(body);

  if (accountId !== undefined && accountId !== userId) {
    throw new HttpError(409, 'Your Google account changed. Reopen your playlists to start a new mix.');
  }
  if (typeof maxVideos !== 'number' || !Number.isInteger(maxVideos) || maxVideos < 1 || maxVideos > MAX_BLEND_SIZE) {
    throw new HttpError(400, `maxVideos must be a whole number between 1 and ${MAX_BLEND_SIZE}`);
  }
  if (timestamp !== undefined && (typeof timestamp !== 'number' || !Number.isFinite(timestamp))) {
    throw new HttpError(400, 'timestamp must be a number');
  }

  const ids = parseIdList(playlistIds, isPlaylistId, { field: 'playlistIds', max: MAX_BLEND_PLAYLISTS });
  return {
    // Each playlist costs a YouTube call, so a repeated ID must not buy a repeated call.
    playlistIds: [...new Set(ids)],
    maxVideos,
    seed: timestamp,
  };
}

/**
 * Blend videos from the user's playlists into one shuffled selection.
 * Without `playlistIds`, every playlist the user owns takes part.
 * @route POST /api/playlists/blend
 */
export const blendPlaylists = async (req: Request, res: Response) => {
  const { accessToken, id } = requireUser(req);
  const { playlistIds: requestedIds, maxVideos, seed } = parseBlendRequest(req.body, id);

  if (requestedIds.length === 0) res.locals.reserveQuota(1);
  const playlistIds =
    requestedIds.length > 0
      ? requestedIds
      : ((await listMyPlaylists(accessToken)).items ?? []).map((playlist) => playlist.id);
  if (playlistIds.length === 0) {
    throw new HttpError(404, 'No playlists found to blend');
  }

  res.locals.reserveQuota(playlistIds.length);
  const results = await mapSettled(playlistIds, PLAYLIST_FETCH_CONCURRENCY, (playlistId) =>
    listPlaylistVideos(playlistId, accessToken),
  );

  // A video that sits in several playlists must appear in the blend only once.
  const videosById = new Map<string, PlaylistVideo>();
  const failures: unknown[] = [];
  for (const result of results) {
    if (result.status === 'rejected') {
      failures.push(result.reason);
      continue;
    }
    for (const video of result.value) {
      if (!videosById.has(video.id)) videosById.set(video.id, video);
    }
  }

  // An expired token outranks everything: a partial blend would hide that the
  // session is over. Otherwise one unreadable playlist should not spoil the
  // blend, unless that leaves nothing to show. Then a failure is the answer,
  // not "no videos", which would blame playlists that merely happen to be empty.
  // A used-up quota goes first: unlike a missing playlist, waiting fixes it.
  const allVideos = [...videosById.values()];
  const expiredSession = failures.find(isRejectedToken);
  if (expiredSession || (allVideos.length === 0 && failures.length > 0)) {
    throw expiredSession ?? failures.find(isUsedUpQuota) ?? failures[0];
  }
  if (allVideos.length === 0) {
    throw new HttpError(404, 'No videos found in the selected playlists');
  }
  if (failures.length > 0) {
    console.warn(`Blend skipped ${failures.length} of ${results.length} playlists that could not be read`);
  }

  const videos = shuffle(allVideos, seed).slice(0, maxVideos);
  res.json({
    success: true,
    blendedPlaylist: {
      title: 'Mixed Playlist',
      description: 'A custom mix of videos from your playlists',
      videos,
      totalVideos: allVideos.length,
      selectedVideos: videos.length,
      skippedPlaylists: failures.length,
    },
  });
};
