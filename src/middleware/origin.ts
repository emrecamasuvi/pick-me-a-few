import type { RequestHandler } from 'express';
import { HttpError } from './errors.ts';

const READ_ONLY_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Refuses state-changing requests that a browser sends on behalf of another
 * site. `SameSite=Lax` already keeps the session cookie off such requests, but
 * the response to one could still replace that cookie, which amounts to a
 * forced logout.
 *
 * Browsers attach `Origin` to every such request. A client without one (curl,
 * a server) holds no ambient cookies to abuse and is let through.
 */
export const rejectForeignOrigins =
  (allowedOrigin: string): RequestHandler =>
  (req, _res, next) => {
    const origin = req.get('origin');
    if (!READ_ONLY_METHODS.has(req.method) && origin !== undefined && origin !== allowedOrigin) {
      throw new HttpError(403, 'Requests from other sites are not allowed');
    }
    next();
  };
