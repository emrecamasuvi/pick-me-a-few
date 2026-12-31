import type { Request, RequestHandler, Response } from 'express';
import session from 'express-session';
import type { AppConfig } from '../config/env.ts';

const COOKIE_NAME = 'connect.sid';

/**
 * As long as Google's access token, which is all a session is good for: it
 * lasts about an hour and there is no refresh token.
 */
const SESSION_MAX_AGE_MS = 60 * 60 * 1000;
const SWEEP_INTERVAL_MS = 10 * 60 * 1000;

export function createSession(config: AppConfig): RequestHandler {
  // The memory store drops an expired session only when that same session is
  // read again. Abandoned ones, access token included, would stay for good,
  // so list them now and then: listing is what purges the expired.
  const store = new session.MemoryStore();
  setInterval(() => store.all(() => {}), SWEEP_INTERVAL_MS).unref();

  return session({
    store,
    name: COOKIE_NAME,
    secret: config.sessionSecret,
    resave: false,
    // No cookie and no stored session until someone actually starts a login.
    saveUninitialized: false,
    cookie: {
      secure: config.isProduction,
      httpOnly: true,
      sameSite: 'lax',
      maxAge: SESSION_MAX_AGE_MS,
    },
  });
}

/**
 * Deletes the session on the server and leaves the browser's cookie alone.
 * Passport's own `req.logout()` is no substitute: it swaps in a fresh, empty
 * session and sends that cookie, so every signed-out browser would hold a
 * stored session for nothing.
 */
export function destroySession(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.destroy((error?: unknown) => (error ? reject(error) : resolve()));
  });
}

/** Signs the browser out: deletes the session and tells the browser to drop its cookie. */
export async function endSession(req: Request, res: Response): Promise<void> {
  const { path, domain, secure, httpOnly, sameSite } = req.session.cookie;
  await destroySession(req);
  // A browser only drops a cookie when the attributes match the ones it was set with.
  res.clearCookie(COOKIE_NAME, { path, domain, secure: secure === true, httpOnly, sameSite });
}
