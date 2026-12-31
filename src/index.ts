import { createApp } from './app.ts';
import { loadConfig, type AppConfig } from './config/env.ts';
import { GOOGLE_CALLBACK_PATH } from './config/passport.ts';

let config: AppConfig;
try {
  config = loadConfig();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

const onListening = (error?: Error) => {
  if (error) {
    console.error(`Could not start the server: ${error.message}`);
    process.exit(1);
  }
  console.log(`API running at ${config.serverUrl}`);
  console.log(`Google OAuth callback URL: ${config.serverUrl}${GOOGLE_CALLBACK_PATH}`);
  if (!config.youtubeApiKey) {
    console.log('YOUTUBE_API_KEY is not set: playlists can only be viewed after signing in.');
  }
};

const app = createApp(config);
if (config.isProduction) {
  app.listen(config.port, onListening);
} else {
  // In development only this machine may reach the API.
  app.listen(config.port, 'localhost', onListening);
}
