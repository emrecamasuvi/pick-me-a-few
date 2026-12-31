import { defaultPlaylistTitle, isPlaylistId, saveDescription, type YouTubePlaylist } from '../../shared/youtube.ts';
import type { Request, Response } from 'express';
import { requireUser } from '../middleware/auth.ts';
import { describeYouTubeError, HttpError } from '../middleware/errors.ts';
import {
  addVideoToPlaylist,
  createPlaylist as createYouTubePlaylist,
  listMyPlaylists,
  YouTubeApiError,
} from '../services/youtube.ts';
import { bodyFields, isVideoId, parseIdList, parseText } from '../utils/validation.ts';

const MAX_PLAYLIST_VIDEOS = 50;
// YouTube's own limits for playlist metadata.
const MAX_TITLE_LENGTH = 150;
const MAX_DESCRIPTION_LENGTH = 5000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Documented reasons YouTube gives when one particular video cannot go into a
 * playlist while the next one still can. Every other failure (including
 * undocumented `failedPrecondition`) stops the loop so partial results are
 * preserved instead of retrying against a broken playlist or account.
 */
const VIDEO_SPECIFIC_REASONS = new Set([
  'videoNotFound',
  'videoAlreadyInPlaylist',
  'videoAlreadyInAnotherSeriesPlaylist',
]);

/** No answer, or a broken one: YouTube may have carried the request out all the same. */
const isUnconfirmed = (error: unknown): error is YouTubeApiError =>
  error instanceof YouTubeApiError && error.status >= 500;

function parseCreateRequest(body: unknown) {
  const { title, description, videoIds, accountId, saveId } = bodyFields(body);
  if (accountId !== undefined && typeof accountId !== 'string') {
    throw new HttpError(400, 'accountId must be a string');
  }
  if (saveId !== undefined && (typeof saveId !== 'string' || !UUID.test(saveId))) {
    throw new HttpError(400, 'saveId must be a valid UUID');
  }
  const ids = parseIdList(videoIds, isVideoId, { field: 'videoIds', max: MAX_PLAYLIST_VIDEOS });
  if (ids.length === 0) {
    throw new HttpError(400, 'No video IDs provided');
  }

  const marker = saveId && saveDescription(saveId);
  const resolvedDescription = parseText(description, {
    field: 'description',
    max: MAX_DESCRIPTION_LENGTH,
    fallback: marker || 'Created with Pick Me a Few',
  });
  if (marker && marker !== resolvedDescription) {
    throw new HttpError(400, 'description must match the saveId marker');
  }

  return {
    accountId,
    saveId,
    // The same video twice in the request should not be added twice.
    videoIds: [...new Set(ids)],
    title: parseText(title, {
      field: 'title',
      max: MAX_TITLE_LENGTH,
      fallback: defaultPlaylistTitle(),
    }),
    description: resolvedDescription,
  };
}

/**
 * One bounded read-only check of the user's playlists after an unconfirmed
 * create. Identifies the playlist only by its exact opaque `saveId` marker,
 * and only recovers it when there is a single matching empty playlist.
 */
async function findCreatedPlaylist(
  accessToken: string,
  markerDescription: string,
  reserveQuota: Express.Locals['reserveQuota'],
): Promise<YouTubePlaylist | undefined> {
  try {
    reserveQuota(1);
    const { items } = await listMyPlaylists(accessToken);
    const matches = items?.filter(item => item?.snippet?.description === markerDescription);
    if (matches?.length !== 1) return;
    const [match] = matches;
    if (match && isPlaylistId(match.id) && match.contentDetails?.itemCount === 0 &&
        match.status?.privacyStatus === 'private') return match;
  } catch {
    // If the check itself failed, keep the original save outcome unknown.
  }
}

/**
 * Create a private playlist in the user's account and fill it with the given videos.
 * A client that sends `accountId`, the ID of the account it believes is signed
 * in, gets a 409 instead of a playlist in some other account.
 * @route POST /api/playlists/create
 */
export const createPlaylist = async (req: Request, res: Response) => {
  const user = requireUser(req);
  const { accessToken } = user;
  const { title, description, videoIds, accountId, saveId } = parseCreateRequest(req.body);

  // A page can outlive its login: sign in to another account in a second tab
  // and the first tab's mix would be saved there.
  if (accountId !== undefined && accountId !== user.id) {
    throw new HttpError(409, 'Your Google account changed. Nothing was saved.', {
      details: { accountChanged: true },
    });
  }

  // Reserve every insertion together so this budget cannot strand a half-filled playlist.
  res.locals.reserveQuota(50 * (1 + videoIds.length));
  let playlist: YouTubePlaylist;
  try {
    playlist = await createYouTubePlaylist(accessToken, { title, description });
  } catch (error) {
    if (!isUnconfirmed(error)) throw error;
    const recovered = saveId ? await findCreatedPlaylist(accessToken, description, res.locals.reserveQuota) : undefined;
    if (!recovered) {
      // "Try again" would be the wrong advice: a second attempt can make a second playlist.
      throw new HttpError(
        error.status,
        `YouTube did not confirm that "${title}" was created. Check your YouTube library before you save again.`,
        { cause: error, details: { outcomeUnknown: true } },
      );
    }
    playlist = recovered;
  }

  let addedVideos = 0;
  const skippedVideoIds: string[] = [];
  // From here on a playlist exists. A failure must say so, or the client would
  // retry and leave the user with a second, equally incomplete playlist.
  const incomplete = (status: number, message: string, cause?: unknown) => {
    // The video in flight when YouTube stopped answering may have made it in.
    const count = isUnconfirmed(cause) ? `at least ${addedVideos}` : addedVideos;
    return new HttpError(status, `${message} "${title}" was created with ${count} of ${videoIds.length} videos.`, {
      cause,
      details: { playlist, addedVideos, skippedVideoIds },
    });
  };

  // One at a time on purpose: YouTube appends in arrival order and aborts
  // concurrent inserts into the same playlist, so parallel calls would both
  // scramble the blend and randomly fail.
  for (const videoId of videoIds) {
    try {
      await addVideoToPlaylist(accessToken, playlist.id, videoId);
      addedVideos += 1;
    } catch (error) {
      if (!(error instanceof YouTubeApiError)) throw error;
      if (error.status < 500 && error.reason && VIDEO_SPECIFIC_REASONS.has(error.reason)) {
        skippedVideoIds.push(videoId);
        continue;
      }
      const { status, message } = describeYouTubeError(error);
      // Not the usual "please try again": saving again would start a second playlist.
      const reason = isUnconfirmed(error)
        ? 'YouTube stopped answering.'
        : status === 502
          ? 'YouTube could not add the remaining videos.'
          : message;
      throw incomplete(status, reason, error);
    }
  }

  if (addedVideos === 0) {
    throw incomplete(422, 'None of the videos could be added.');
  }

  res.json({
    success: true,
    message: 'Playlist created successfully',
    playlist,
    addedVideos,
    skippedVideoIds,
  });
};
