import { Router, type ErrorRequestHandler, type RequestHandler } from 'express';
import type passport from 'passport';
import type { AppConfig } from '../config/env.ts';
import * as authController from '../controllers/authController.ts';
import { isAuthenticated } from '../middleware/auth.ts';
import type { RateLimits } from '../middleware/rateLimits.ts';

export function createAuthRouter(config: AppConfig, authenticator: passport.Authenticator, limits: RateLimits): Router {
  const router = Router();
  const loginFailed = `${config.frontendUrl}/?error=login_failed`;

  // Passport redirects when a login is refused, but raises when Google itself
  // fails, for example on a replayed callback. The browser is in the middle of
  // a navigation either way, so it gets the same redirect, not a JSON error.
  const redirectFailedLogin: ErrorRequestHandler = (error, _req, res, _next) => {
    console.error(`Google login failed: ${error instanceof Error ? error.name : 'unknown error'}`);
    res.redirect(loginFailed);
  };

  // Passport runs one routine for both routes and tells them apart by the
  // query alone: with `code` or `error` it handles Google's answer, without it
  // starts a login and opens a session. Each route gets only its own half.
  const answersLogin = (query: unknown) => {
    const { code, error } = query as Record<string, unknown>;
    return code !== undefined || error !== undefined;
  };
  const refuseGoogleAnswer: RequestHandler = (req, res, next) => {
    if (answersLogin(req.query)) res.redirect(loginFailed);
    else next();
  };
  const requireGoogleAnswer: RequestHandler = (req, res, next) => {
    if (answersLogin(req.query)) next();
    else res.redirect(loginFailed);
  };

  // Google OAuth: the scopes come from the strategy (see config/passport.ts).
  router.get('/google', limits.login, refuseGoogleAnswer, authenticator.authenticate('google'), redirectFailedLogin);
  router.get(
    '/google/callback',
    limits.login,
    requireGoogleAnswer,
    authenticator.authenticate('google', {
      successRedirect: `${config.frontendUrl}/dashboard`,
      failureRedirect: loginFailed,
    }),
    redirectFailedLogin,
  );

  router.get('/profile', authController.getProfile(Boolean(config.youtubeApiKey)));
  // POST, so that no link or image on another site can sign a user out.
  router.post('/logout', authController.logout);
  router.get('/playlists', isAuthenticated, limits.read, authController.getUserPlaylists);

  return router;
}
