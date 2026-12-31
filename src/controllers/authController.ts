import type { Request, RequestHandler, Response } from 'express';
import { requireUser } from '../middleware/auth.ts';
import { endSession } from '../middleware/session.ts';
import { listMyPlaylists } from '../services/youtube.ts';

/**
 * The signed-in user's public profile.
 * Fields are picked one by one so the session's access token can never leak.
 * @route GET /api/auth/profile
 */
export const getProfile =
  (publicPlaylistLookup: boolean): RequestHandler =>
  (req, res) => {
    // Guests need to know whether to offer lookup. The key stays on the server.
    const { id, displayName, email, photo } = requireUser(req, { publicPlaylistLookup });
    res.json({ success: true, user: { id, displayName, email, photo } });
  };

/**
 * End the session. Succeeds when nobody was signed in, too.
 * @route POST /api/auth/logout
 */
export const logout = async (req: Request, res: Response) => {
  // With nobody signed in there is nothing to end, and no cookie to send.
  if (req.isAuthenticated()) await endSession(req, res);
  res.json({ success: true });
};

/**
 * The signed-in user's YouTube playlists, as YouTube lists them.
 * @route GET /api/auth/playlists
 */
export const getUserPlaylists = async (req: Request, res: Response) => {
  const { id, accessToken } = requireUser(req);
  res.locals.reserveQuota(1);
  const playlists = await listMyPlaylists(accessToken);
  res.json({ success: true, ...playlists, accountId: id });
};
