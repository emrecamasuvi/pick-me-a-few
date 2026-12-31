import { Router } from 'express';
import type { AppConfig } from '../config/env.ts';
import * as playlistController from '../controllers/playlistController.ts';
import * as playlistCreationController from '../controllers/playlistCreationController.ts';
import { isAuthenticated } from '../middleware/auth.ts';
import type { RateLimits } from '../middleware/rateLimits.ts';

export function createApiRouter(config: AppConfig, limits: RateLimits): Router {
  const router = Router();

  router.get('/playlist/:id', limits.read, playlistController.getPlaylistById(config.youtubeApiKey));
  router.post('/playlists/blend', isAuthenticated, limits.blend, playlistController.blendPlaylists);
  router.post('/playlists/create', isAuthenticated, limits.save, playlistCreationController.createPlaylist);

  return router;
}
