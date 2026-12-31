import type { RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { HttpError } from './errors.ts';

// Everyone using this server shares its Google Cloud project's YouTube quota.
// Reading a list uses 1 unit. Creating a playlist or adding one video uses 50,
// so saving the default five picks reserves 300 units.

const MINUTE = 60_000;

/** Reserve a batch synchronously, before its first write or any parallel reads. */
export function dailyBudget(limit: number): RequestHandler {
  const pacific = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles' });
  let day = '';
  let remaining = 0;
  function reserveQuota(units: number) {
    const today = pacific.format(new Date());
    if (today !== day) {
      day = today;
      remaining = limit;
    }
    if (units > remaining) throw new HttpError(429, 'This request exceeds the remaining YouTube budget for today.');
    remaining -= units;
  }
  return (_req, res, next) => {
    res.locals.reserveQuota = reserveQuota;
    next();
  };
}

/**
 * Some proxies, Azure Application Gateway among them, forward the client as
 * "address:port". The port changes with every connection and must not make
 * each one look like a new client.
 */
export const withoutPort = (ip: string) => ip.replace(/^(\d+\.\d+\.\d+\.\d+):\d+$|^\[(.+)\]:\d+$/, '$1$2');

const perClient = (windowMs: number, limit: number, what: string): RequestHandler =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // Signed-in users are counted per account, everyone else per address.
    keyGenerator: (req) => (req.user ? `user:${req.user.id}` : `ip:${ipKeyGenerator(withoutPort(req.ip ?? ''))}`),
    message: { success: false, error: `Too many ${what}. Please try again later.` },
  });

export interface RateLimits {
  /** Login starts and callbacks: free at YouTube, but each one can open a session. */
  login: RequestHandler;
  /** Playlist and playlist-item lookups: 1 unit each. */
  read: RequestHandler;
  /** Blends: 1 unit for each playlist involved. */
  blend: RequestHandler;
  /** Saved playlists: 50 units, plus 50 for each video. */
  save: RequestHandler;
}

/** Fresh counters for one app instance. */
export const createRateLimits = (): RateLimits => ({
  login: perClient(15 * MINUTE, 30, 'login attempts'),
  read: perClient(MINUTE, 30, 'playlist lookups'),
  blend: perClient(MINUTE, 20, 'blends'),
  save: perClient(60 * MINUTE, 5, 'saved playlists'),
});
