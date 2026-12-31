import cors from 'cors';
import express, { type Express } from 'express';
import type { AppConfig } from './config/env.ts';
import { createPassport, type GoogleEndpoints } from './config/passport.ts';
import { errorHandler, notFound } from './middleware/errors.ts';
import { rejectForeignOrigins } from './middleware/origin.ts';
import { createRateLimits, dailyBudget } from './middleware/rateLimits.ts';
import { createSession } from './middleware/session.ts';
import { createApiRouter } from './routes/api.ts';
import { createAuthRouter } from './routes/auth.ts';

export function createApp(config: AppConfig, googleEndpoints?: GoogleEndpoints): Express {
  const app = express();
  app.disable('x-powered-by');
  // Behind a TLS-terminating proxy Express must trust it, both to set `secure`
  // cookies and to tell clients apart. With no proxy, trusting those headers
  // would let anyone pick their own address and dodge the rate limits.
  app.set('trust proxy', config.trustProxy);

  app.use(cors({ origin: config.frontendUrl, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(createSession(config));

  const authenticator = createPassport(config, googleEndpoints);
  app.use(authenticator.initialize());
  app.use(authenticator.session());

  app.get('/', (_req, res) => {
    res.json({ message: 'Welcome to the Pick Me a Few API', status: 'Server is running', version: '1.0.0' });
  });

  // Every API response is per-user or quota-backed: none of it belongs in a shared cache.
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', rejectForeignOrigins(config.frontendUrl));
  app.use('/api', dailyBudget(config.youtubeDailyBudget));
  const limits = createRateLimits();
  app.use('/api/auth', createAuthRouter(config, authenticator, limits));
  app.use('/api', createApiRouter(config, limits));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
