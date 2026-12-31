import type { ErrorRequestHandler, RequestHandler } from 'express';
import { isRejectedToken, YouTubeApiError } from '../services/youtube.ts';
import { destroySession } from './session.ts';

interface HttpErrorOptions {
  /** Extra fields for the response body, such as what a half-finished operation already created. */
  details?: Record<string, unknown>;
  /** The failure behind this one. A wrapped `YouTubeApiError` is still treated as such. */
  cause?: unknown;
}

/** An error whose message is meant for the client. */
export class HttpError extends Error {
  readonly status: number;
  readonly details: Record<string, unknown> | undefined;

  constructor(status: number, message: string, { details, cause }: HttpErrorOptions = {}) {
    super(message, { cause });
    this.name = 'HttpError';
    this.status = status;
    this.details = details;
  }
}

interface ErrorResponse {
  status: number;
  message: string;
}

const QUOTA_USED_UP: ErrorResponse = {
  status: 429,
  message: 'The YouTube quota for this app is used up for now. Please try again later.',
};

/** Failures the user can act on, by Google's reason code. */
const BY_REASON = new Map<string, ErrorResponse>([
  ['quotaExceeded', QUOTA_USED_UP],
  ['dailyLimitExceeded', QUOTA_USED_UP],
  ['rateLimitExceeded', QUOTA_USED_UP],
  ['userRateLimitExceeded', QUOTA_USED_UP],
  [
    'insufficientPermissions',
    {
      status: 403,
      message: 'This app is not allowed to manage your YouTube playlists. Sign out, then sign in again to grant access.',
    },
  ],
  [
    'youtubeSignupRequired',
    {
      status: 403,
      message: 'This Google account has no YouTube channel yet. Create one on youtube.com, then try again.',
    },
  ],
  // YouTube's answer to an ID that has the right shape but names nothing.
  ['invalid', { status: 404, message: 'YouTube could not find that playlist or video.' }],
  ['playlistItemsNotAccessible', { status: 403, message: 'That playlist is private.' }],
  [
    'maxPlaylistExceeded',
    {
      status: 409,
      message: 'Your channel has as many playlists as YouTube allows. Delete one, then try again.',
    },
  ],
]);

/**
 * What a client is told about a failed YouTube call. The wording is ours on
 * purpose: Google's messages describe the server's project and credentials,
 * and those belong in the server log.
 */
export function describeYouTubeError(error: YouTubeApiError): ErrorResponse {
  const known = error.reason ? BY_REASON.get(error.reason) : undefined;
  if (known) return known;

  switch (error.status) {
    case 401:
      return { status: 401, message: 'Your Google session expired. Please sign in again.' };
    case 403:
      return { status: 403, message: 'YouTube refused this request.' };
    case 404:
      return { status: 404, message: 'YouTube could not find that playlist or video.' };
    case 429:
      return QUOTA_USED_UP;
    case 504:
      return { status: 504, message: 'YouTube took too long to answer. Please try again.' };
    default:
      return { status: 502, message: 'YouTube could not complete the request. Please try again.' };
  }
}

/** The YouTube failure behind an error, thrown as is or wrapped in an `HttpError` that adds context. */
const youtubeFailure = (error: unknown) => {
  if (error instanceof YouTubeApiError) return error;
  return error instanceof HttpError && error.cause instanceof YouTubeApiError ? error.cause : undefined;
};

/** Errors Express raises itself, such as a malformed JSON body or an undecodable URL. */
function describeFrameworkError(error: unknown): ErrorResponse | undefined {
  if (typeof error !== 'object' || error === null || !('status' in error)) return undefined;
  const { status } = error;
  if (typeof status !== 'number' || status < 400 || status > 499) return undefined;

  const exposed = 'expose' in error && error.expose === true && error instanceof Error;
  return { status, message: exposed ? error.message : 'Bad request' };
}

function describe(error: unknown): ErrorResponse {
  if (error instanceof HttpError) return { status: error.status, message: error.message };
  if (error instanceof YouTubeApiError) return describeYouTubeError(error);

  const frameworkError = describeFrameworkError(error);
  if (frameworkError) return frameworkError;

  // The stack and nothing else. Error objects from the OAuth libraries carry
  // whole upstream responses as properties, and those do not belong in a log.
  console.error('Unhandled error:', error instanceof Error ? error.stack : `a thrown ${typeof error}`);
  return { status: 500, message: 'Internal server error' };
}

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ success: false, error: 'Not found' });
};

/**
 * The single place where a rejected handler becomes a response. Express 5
 * forwards rejected promises here, so controllers just `await` and throw.
 */
export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const { status, message } = describe(error);
  const details = error instanceof HttpError ? error.details : undefined;
  const respond = () => res.status(status).json({ ...details, success: false, error: message });

  const upstream = youtubeFailure(error);
  if (upstream) {
    // Status and reason code only: Google's message can describe the project's credentials.
    // The route pattern, not the URL, which would put users' playlist IDs in the log.
    const route = (req.route as { path?: string } | undefined)?.path ?? '';
    console.error(`YouTube API error on ${req.method} ${route}: ${upstream.status} ${upstream.reason ?? 'unknown'}`);
  }

  if (isRejectedToken(upstream) && req.isAuthenticated()) {
    // Google no longer accepts the stored access token, so the session is
    // useless: delete it. The cookie stays. This answer may be late, and by
    // then the browser can hold the cookie of a newer login, which clearing
    // "the" cookie would end.
    destroySession(req)
      .catch(() => console.error('Could not end an expired session'))
      .then(respond);
    return;
  }

  respond();
};
