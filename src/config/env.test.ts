import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.ts';
import { loadConfig } from './env.ts';

const readEnvTemplate = () => parseEnv(readFileSync(new URL('../../.env.example', import.meta.url), 'utf8'));

const production = {
  NODE_ENV: 'production',
  GOOGLE_CLIENT_ID: 'id',
  GOOGLE_CLIENT_SECRET: 'secret',
  SESSION_SECRET: 'session-secret',
  SERVER_URL: 'https://api.example.com',
  FRONTEND_URL: 'https://app.example.com',
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('loadConfig', () => {
  it('names every missing variable at once', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(
      'Missing environment variables: SERVER_URL, FRONTEND_URL, SESSION_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET.',
    );
  });

  it('falls back to localhost outside production', () => {
    const config = loadConfig({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', SESSION_SECRET: 's', PORT: '5055' });

    expect(config).toMatchObject({ port: 5055, serverUrl: 'http://localhost:5055', frontendUrl: 'http://localhost:5173' });
  });

  it('stores the web app origin the way browsers send it', () => {
    // CORS and the cross-site check compare the `Origin` header to this literally.
    const config = loadConfig({ ...production, FRONTEND_URL: 'https://App.Example.com:443/' });

    expect(config.frontendUrl).toBe('https://app.example.com');
  });

  it('keeps a path prefix on the API URL but not a trailing slash', () => {
    expect(loadConfig({ ...production, SERVER_URL: 'https://example.com/api-host/' }).serverUrl).toBe(
      'https://example.com/api-host',
    );
  });

  it.each([
    ['FRONTEND_URL', 'app.example.com'],
    ['FRONTEND_URL', 'https://app.example.com/sub'],
    ['FRONTEND_URL', 'ftp://app.example.com'],
    ['SERVER_URL', 'api.example.com'],
    ['SERVER_URL', 'https://api.example.com/?debug=1'],
    ['PORT', '-5'],
    ['PORT', '99999'],
    ['PORT', 'http'],
    ['TRUST_PROXY', 'yes'],
    ['YOUTUBE_DAILY_BUDGET', '1.2'],
    ['YOUTUBE_DAILY_BUDGET', '-1'],
  ])('rejects %s=%s', (name, value) => {
    expect(() => loadConfig({ ...production, [name]: value })).toThrow(name);
  });

  it('rejects a mangled API key without repeating it', () => {
    expect(() => loadConfig({ ...production, YOUTUBE_API_KEY: '"AIza secret"' })).toThrow(
      /^YOUTUBE_API_KEY contains characters an API key cannot have/,
    );
  });

  it('ships a root .env.example with blank credentials that requires OAuth config', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const template = readEnvTemplate();

    expect(template).toMatchObject({
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
      SESSION_SECRET: '',
      YOUTUBE_API_KEY: '',
    });
    expect(() => loadConfig(template)).toThrow(
      'Missing environment variables: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET. Copy .env.example to .env and fill them in.',
    );
    expect(() => loadConfig({ ...template, GOOGLE_CLIENT_ID: 'dummy-client-id', GOOGLE_CLIENT_SECRET: '   ' })).toThrow(
      'Missing environment variables: GOOGLE_CLIENT_SECRET.',
    );
  });

  it('loads and wires the app with dummy OAuth values and no YouTube API key', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const config = loadConfig({
      ...readEnvTemplate(),
      GOOGLE_CLIENT_ID: 'dummy-client-id.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'dummy-client-secret',
    });

    expect(config).toMatchObject({
      isProduction: false,
      port: 5001,
      serverUrl: 'http://localhost:5001',
      frontendUrl: 'http://localhost:5173',
      googleClientId: 'dummy-client-id.apps.googleusercontent.com',
      googleClientSecret: 'dummy-client-secret',
      youtubeApiKey: undefined,
    });
    expect(config.sessionSecret).toMatch(/^[0-9a-f]{64}$/);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(() => createApp(config)).not.toThrow();
  });
});
