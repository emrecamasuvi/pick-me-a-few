import express, { type Express } from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { vi } from 'vitest';
import type { AppConfig } from './config/env.ts';
import type { GoogleEndpoints } from './config/passport.ts';

export const testConfig: AppConfig = {
  isProduction: false,
  port: 0,
  trustProxy: 0,
  serverUrl: 'http://localhost:5001',
  frontendUrl: 'http://localhost:5173',
  sessionSecret: 'test-session-secret',
  googleClientId: 'test-client-id',
  googleClientSecret: 'test-client-secret',
  youtubeApiKey: 'test-api-key',
  youtubeDailyBudget: 10_000,
};

/** The account the fake Google signs in. */
export const testUser = {
  id: 'user-1',
  displayName: 'Ada Lovelace',
  email: 'ada@example.com',
  photo: 'https://example.com/ada.jpg',
  accessToken: 'mock-user-access-token',
};

const servers: Server[] = [];

/** Starts `app` on a free port and returns its base URL. Pair with `closeServers` in `afterEach`. */
export async function serve(app: Express): Promise<string> {
  const server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  servers.push(server);
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

export async function closeServers(): Promise<void> {
  await Promise.all(
    servers.splice(0).map((server) => {
      // Keep-alive sockets from `fetch` would otherwise hold each server open for seconds.
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    }),
  );
}

/**
 * A stand-in for Google's OAuth servers, so tests can run the real login:
 * it trades any code for `testUser`'s token and serves that user's profile.
 */
export async function fakeGoogle() {
  const profileRequests: { url: string; authorization: string | undefined }[] = [];
  /** Flip to make the next code-for-token exchange fail, as Google does for a replayed code. */
  const behaviour = { rejectCodes: false, tokenLifetimeSeconds: 3599 };

  const google = express();
  google.post('/token', (_req, res) => {
    if (behaviour.rejectCodes) {
      res.status(400).json({ error: 'invalid_grant', error_description: 'secret detail from Google' });
      return;
    }
    res.json({ access_token: testUser.accessToken, token_type: 'Bearer', expires_in: behaviour.tokenLifetimeSeconds });
  });
  google.get('/userinfo', (req, res) => {
    profileRequests.push({ url: req.originalUrl, authorization: req.headers.authorization });
    res.json({
      sub: testUser.id,
      name: testUser.displayName,
      email: testUser.email,
      email_verified: true,
      picture: testUser.photo,
    });
  });

  const origin = await serve(google);
  const endpoints: GoogleEndpoints = {
    authorizationURL: `${origin}/authorize`,
    tokenURL: `${origin}/token`,
    userProfileURL: `${origin}/userinfo`,
  };
  return { endpoints, profileRequests, behaviour };
}

/** The `name=value` pair of the session cookie a response sets, if it sets one. */
export const sessionCookie = (response: Response) => response.headers.getSetCookie()[0]?.split(';')[0];

/** Starts a login at `api` and returns the session cookie with the `state` Google would hand back. */
export async function startLogin(api: string) {
  const response = await fetch(`${api}/api/auth/google`, { redirect: 'manual' });
  const redirect = new URL(response.headers.get('location') ?? '');
  return { response, redirect, cookie: sessionCookie(response) ?? '', state: redirect.searchParams.get('state') ?? '' };
}

/** Whether a response tells the browser to drop its session cookie. */
export const clearsSessionCookie = (response: Response) =>
  response.headers.getSetCookie().some((cookie) => /^connect\.sid=;.*Expires=Thu, 01 Jan 1970/.test(cookie));

/** Runs the whole login against the fake Google and returns the signed-in session cookie. */
export async function signIn(api: string): Promise<string> {
  const { cookie, state } = await startLogin(api);
  const callback = await fetch(`${api}/api/auth/google/callback?code=test-code&state=${state}`, {
    redirect: 'manual',
    headers: { cookie },
  });
  // Passport swaps the session for a new one on login, so the cookie changes.
  return sessionCookie(callback) ?? cookie;
}

export interface YouTubeCall {
  url: URL;
  method: string;
  headers: Headers;
  body: unknown;
}

export const json = (body: unknown, status = 200) => Response.json(body, { status });

/** An error in the shape the YouTube API answers with. */
export const youtubeError = (status: number, reason: string, message = `Google says: ${reason}`) =>
  json({ error: { code: status, message, errors: [{ reason, message }] } }, status);

/**
 * Replaces `fetch` for googleapis.com only (requests to the app under test still
 * go out for real) and records every YouTube call in order.
 */
export function stubYouTube(respond: (call: YouTubeCall) => Response | Promise<Response>): YouTubeCall[] {
  const realFetch = globalThis.fetch;
  const calls: YouTubeCall[] = [];

  vi.stubGlobal('fetch', async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== 'www.googleapis.com') return realFetch(input, init);

    const call: YouTubeCall = {
      url,
      method: init.method ?? 'GET',
      headers: new Headers(init.headers),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    return respond(call);
  });

  return calls;
}
