import type { Request, RequestHandler } from 'express';
import { HttpError } from './errors.ts';

/** The signed-in user, or a 401 for the error handler to answer with. */
export function requireUser(req: Request, signedOutDetails?: Record<string, unknown>): Express.User {
  if (!req.isAuthenticated() || !req.user) {
    throw new HttpError(401, 'Not authenticated', { details: signedOutDetails });
  }
  return req.user;
}

export const isAuthenticated: RequestHandler = (req, _res, next) => {
  requireUser(req);
  next();
};
