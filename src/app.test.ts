import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app.ts';
import {
  clearsSessionCookie,
  closeServers,
  fakeGoogle,
  json,
  serve,
  signIn,
  startLogin,
  stubYouTube,
  testConfig,
  testUser,
  youtubeError,
} from './testing.ts';

/** The real app, wired to a fake Google so that logins can complete. */
async function startApi(youtubeDailyBudget = testConfig.youtubeDailyBudget) {
  const google = await fakeGoogle();
  const api = await serve(createApp({ ...testConfig, youtubeDailyBudget }, google.endpoints));
  return { api, google };
}

const client = (api: string, cookie = '') => ({
  get: (path: string) => fetch(`${api}${path}`, { headers: { cookie }, redirect: 'manual' }),
  post: (path: string, body: unknown = {}, headers: Record<string, string> = {}) =>
    fetch(`${api}${path}`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
});

/** A client that went through the real login flow. */
async function signedIn() {
  const { api, google } = await startApi();
  return { ...client(api, await signIn(api)), google };
}

const playlistItem = (videoId: string) => ({
  id: `item-${videoId}`,
  snippet: {
    title: `Video ${videoId}`,
    resourceId: { videoId },
    thumbnails: { medium: { url: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` } },
  },
});

const insertedVideoId = (body: unknown) =>
  (body as { snippet: { resourceId: { videoId: string } } }).snippet.resourceId.videoId;

const isPlaylistInsert = (url: URL) => url.pathname.endsWith('/playlists');

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await closeServers();
});

describe('signed out', () => {
  it('rejects every account route with 401', async () => {
    const { get, post } = client((await startApi()).api);

    const responses = await Promise.all([
      get('/api/auth/profile'),
      get('/api/auth/playlists'),
      post('/api/playlists/blend'),
      post('/api/playlists/create', { videoIds: ['dQw4w9WgXcQ'] }),
    ]);

    expect(responses.map((response) => response.status)).toEqual([401, 401, 401, 401]);
    expect(await responses[0]?.json()).toEqual({
      success: false, error: 'Not authenticated', publicPlaylistLookup: true,
    });
  });

  it('disables guest lookup without an API key and still reads playlists after sign-in', async () => {
    const google = await fakeGoogle();
    const api = await serve(createApp({ ...testConfig, youtubeApiKey: undefined }, google.endpoints));
    const calls = stubYouTube(() => json({ items: [playlistItem('a')] }));
    const guest = client(api);

    const profile = await guest.get('/api/auth/profile');
    expect(profile.status).toBe(401);
    expect(await profile.json()).toEqual({
      success: false, error: 'Not authenticated', publicPlaylistLookup: false,
    });
    expect((await guest.get('/api/playlist/PLone')).status).toBe(503);
    expect(calls).toHaveLength(0);

    const member = client(api, await signIn(api));
    expect((await member.get('/api/playlist/PLone')).status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.headers.get('Authorization')).toBe(`Bearer ${testUser.accessToken}`);
    expect(calls[0]?.headers.has('X-Goog-Api-Key')).toBe(false);
  });

  it('sets no session cookie until a login starts', async () => {
    const { get } = client((await startApi()).api);

    expect((await get('/')).headers.getSetCookie()).toEqual([]);
    expect((await get('/api/auth/profile')).headers.getSetCookie()).toEqual([]);
  });

  it('starts the Google login with a session-bound state and write access to YouTube', async () => {
    const { api } = await startApi();

    const { response, redirect, state } = await startLogin(api);

    expect(response.status).toBe(302);
    expect(state).not.toBe('');
    expect(redirect.searchParams.get('scope')?.split(' ')).toEqual([
      'profile',
      'email',
      'https://www.googleapis.com/auth/youtube',
    ]);
    expect(redirect.searchParams.get('redirect_uri')).toBe('http://localhost:5001/api/auth/google/callback');
    expect(response.headers.getSetCookie()[0]).toMatch(/HttpOnly; SameSite=Lax/);
  });

  it('refuses a login callback whose state does not belong to the session', async () => {
    const { api } = await startApi();
    const { get } = client(api);
    const { cookie, state } = await startLogin(api);
    const failed = 'http://localhost:5173/?error=login_failed';

    // No session at all, the right session with a forged state, the right state without its session.
    const noSession = await get('/api/auth/google/callback?code=abc&state=forged');
    const forgedState = await client(api, cookie).get('/api/auth/google/callback?code=abc&state=forged');
    const stolenState = await get(`/api/auth/google/callback?code=abc&state=${state}`);

    expect([noSession, forgedState, stolenState].map((response) => response.headers.get('location'))).toEqual([
      failed,
      failed,
      failed,
    ]);
    expect((await client(api, cookie).get('/api/auth/profile')).status).toBe(401);
  });

  it('sends the browser back to the web app when Google fails mid-login', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { api, google } = await startApi();
    google.behaviour.rejectCodes = true;
    const { cookie, state } = await startLogin(api);

    const callback = await client(api, cookie).get(`/api/auth/google/callback?code=replayed&state=${state}`);

    expect(callback.status).toBe(302);
    expect(callback.headers.get('location')).toBe('http://localhost:5173/?error=login_failed');
    expect(log.mock.calls).toEqual([['Google login failed: TokenError']]);
  });

  it('starts no login from a callback that carries no answer from Google', async () => {
    const { get } = client((await startApi()).api);

    const response = await get('/api/auth/google/callback');

    expect(response.headers.get('location')).toBe('http://localhost:5173/?error=login_failed');
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it('lets nobody feed the login start an answer from Google', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { get } = client((await startApi()).api);

    const responses = [
      await get('/api/auth/google?error=access_denied&error_description=text-for-the-log'),
      await get('/api/auth/google?code=abc&state=forged'),
    ];

    for (const response of responses) {
      expect(response.headers.get('location')).toBe('http://localhost:5173/?error=login_failed');
      expect(response.headers.getSetCookie()).toEqual([]);
    }
    expect(log).not.toHaveBeenCalled();
  });

  it('rations login attempts per client', async () => {
    const { get } = client((await startApi()).api);

    const statuses: number[] = [];
    for (let request = 0; request < 31; request += 1) {
      statuses.push((await get('/api/auth/google')).status);
    }

    expect(statuses.slice(0, 30)).toEqual(Array(30).fill(302));
    expect(statuses[30]).toBe(429);
  });

  it('hands out no session for signing out while signed out', async () => {
    const { post } = client((await startApi()).api);

    const response = await post('/api/auth/logout');

    expect(await response.json()).toEqual({ success: true });
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it('rejects malformed playlist IDs before calling YouTube', async () => {
    const calls = stubYouTube(() => json({ items: [] }));
    const { get } = client((await startApi()).api);

    const injected = await get(`/api/playlist/${encodeURIComponent('PL1&key=other')}`);
    const undecodable = await get('/api/playlist/%E0%A4%A');

    expect([injected.status, undecodable.status]).toEqual([400, 400]);
    expect(calls).toHaveLength(0);
  });

  it('serves public playlists with the server key and hides why a lookup failed', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls = stubYouTube(({ url }) =>
      url.searchParams.get('playlistId') === 'PLpublic'
        ? json({ items: [playlistItem('a')], pageInfo: { totalResults: 1 } })
        : youtubeError(403, 'quotaExceeded', 'Quota exceeded for project 1234567890'),
    );
    const { get } = client((await startApi()).api);

    const found = await get('/api/playlist/PLpublic');
    expect(found.status).toBe(200);
    expect(await found.json()).toMatchObject({ success: true, pageInfo: { totalResults: 1 } });
    expect(found.headers.get('cache-control')).toBe('no-store');
    expect(calls[0]?.headers.get('X-Goog-Api-Key')).toBe('test-api-key');

    const failed = await get('/api/playlist/PLother');
    expect(failed.status).toBe(502);
    expect(await failed.json()).toEqual({ success: false, error: 'Playlist lookup is unavailable right now' });
    // The operator learns the cause from the log, minus Google's free-form message.
    expect(log.mock.calls).toEqual([['YouTube API error on GET /playlist/:id: 403 quotaExceeded']]);
  });

  it('calls a playlist that YouTube does not know "not found", whichever way YouTube says so', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stubYouTube(({ url }) =>
      ({
        PLgone: youtubeError(404, 'playlistNotFound'),
        PLprivate: youtubeError(403, 'playlistItemsNotAccessible'),
      })[url.searchParams.get('playlistId') ?? ''] ?? youtubeError(400, 'invalid'),
    );
    const { get } = client((await startApi()).api);
    const { get: getSignedIn } = await signedIn();

    for (const response of [
      await get('/api/playlist/PLgone'),
      await get('/api/playlist/PLnonsense'),
      await get('/api/playlist/PLprivate'),
    ]) {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ success: false, error: 'Playlist not found, or it is private' });
    }
    expect((await getSignedIn('/api/playlist/PLnonsense')).status).toBe(404);
  });

  it('answers malformed JSON with 400 instead of crashing', async () => {
    const { api } = await startApi();

    const response = await fetch(`${api}/api/playlists/blend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not json',
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ success: false });
  });

  it('rations playlist lookups per client', async () => {
    stubYouTube(() => json({ items: [] }));
    const { get } = client((await startApi()).api);

    const statuses: number[] = [];
    for (let request = 0; request < 31; request += 1) {
      statuses.push((await get('/api/playlist/PLpublic')).status);
    }

    expect(statuses.slice(0, 30)).toEqual(Array(30).fill(200));
    expect(statuses[30]).toBe(429);
  });
});

describe('signed in', () => {
  it('logs in without ever putting the access token in a URL', async () => {
    const { get, google } = await signedIn();

    expect(google.profileRequests).toEqual([{ url: '/userinfo', authorization: `Bearer ${testUser.accessToken}` }]);
    expect((await get('/api/auth/profile')).status).toBe(200);
  });

  it('never returns the access token with the profile', async () => {
    const { get } = await signedIn();

    const text = await (await get('/api/auth/profile')).text();

    expect(JSON.parse(text)).toEqual({
      success: true,
      user: { id: testUser.id, displayName: testUser.displayName, email: testUser.email, photo: testUser.photo },
    });
    expect(text).not.toContain(testUser.accessToken);
  });

  it('signs out on POST only', async () => {
    const { get, post } = await signedIn();

    expect((await get('/api/auth/logout')).status).toBe(404);
    expect((await get('/api/auth/profile')).status).toBe(200);

    const loggedOut = await post('/api/auth/logout');
    expect(await loggedOut.json()).toEqual({ success: true });
    // The cookie goes, and no fresh session takes its place.
    expect(loggedOut.headers.getSetCookie()).toHaveLength(1);
    expect(clearsSessionCookie(loggedOut)).toBe(true);
    expect((await get('/api/auth/profile')).status).toBe(401);
  });

  it('signs the user out once the access token has run out', async () => {
    const calls = stubYouTube(() => json({ items: [playlistItem('a')] }));
    const { api, google } = await startApi();
    google.behaviour.tokenLifetimeSeconds = 60;
    const { get } = client(api, await signIn(api));
    expect((await get('/api/auth/profile')).status).toBe(200);

    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 61_000);

    expect((await get('/api/auth/profile')).status).toBe(401);
    // Not a doomed call with the dead token: a public lookup like anyone else's.
    expect((await get('/api/playlist/PLpublic')).status).toBe(200);
    expect(calls.map((call) => call.headers.get('X-Goog-Api-Key'))).toEqual(['test-api-key']);
  });

  it('ignores a sign-out that another site makes the browser send', async () => {
    const { get, post } = await signedIn();

    const forged = await post('/api/auth/logout', {}, { Origin: 'https://evil.example' });
    expect(forged.status).toBe(403);
    expect(forged.headers.getSetCookie()).toEqual([]);
    expect((await get('/api/auth/profile')).status).toBe(200);

    const own = await post('/api/auth/logout', {}, { Origin: testConfig.frontendUrl });
    expect(own.status).toBe(200);
    expect((await get('/api/auth/profile')).status).toBe(401);
  });

  it('keeps the session when the account merely has no YouTube channel', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stubYouTube(() => youtubeError(401, 'youtubeSignupRequired'));
    const { get } = await signedIn();

    const response = await get('/api/auth/playlists');

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      success: false,
      error: 'This Google account has no YouTube channel yet. Create one on youtube.com, then try again.',
    });
    expect((await get('/api/auth/profile')).status).toBe(200);
  });

  it('reads playlists with the user token, not the server key', async () => {
    const calls = stubYouTube(() => json({ items: [playlistItem('a')] }));
    const { get } = await signedIn();

    await get('/api/playlist/PLprivate');

    expect(calls[0]?.headers.get('Authorization')).toBe(`Bearer ${testUser.accessToken}`);
    expect(calls[0]?.headers.has('X-Goog-Api-Key')).toBe(false);
  });

  it('binds playlist selection to the account that supplied it', async () => {
    const calls = stubYouTube(() => json({ items: [] }));
    const { get, post } = await signedIn();
    expect(await (await get('/api/auth/playlists')).json()).toMatchObject({ accountId: testUser.id });
    const switched = await post('/api/playlists/blend', { accountId: 'old-account', playlistIds: ['PLold'] });
    expect(switched.status).toBe(409);
    expect(calls).toHaveLength(1);
  });

  it('reserves a whole save before writing, sharing the budget with public lookups and blends', async () => {
    const calls = stubYouTube(({ method }) => method === 'GET'
      ? json({ items: [playlistItem('video000001')] })
      : json({ id: 'PLok' }));
    const { api } = await startApi(102);
    const { post } = client(api, await signIn(api));
    expect((await client(api).get('/api/playlist/PLone')).status).toBe(200);
    expect((await post('/api/playlists/blend', { playlistIds: ['PLone', 'PLone'] })).status).toBe(200);
    const tooBig = await post('/api/playlists/create', { videoIds: ['video000001', 'video000002'] });
    expect(tooBig.status).toBe(429);
    expect(calls).toHaveLength(2);
    const attempts = await Promise.all([1, 2].map(() =>
      post('/api/playlists/create', { videoIds: ['video000001'] }),
    ));
    expect(attempts.map(response => response.status).sort()).toEqual([200, 429]);
    expect((await client(api).get('/api/playlist/PLone')).status).toBe(429);
    expect(calls.map(call => call.method)).toEqual(['GET', 'GET', 'POST', 'POST']);
  });

  it('resets the daily budget at midnight Pacific, including summer time', async () => {
    const { api } = await startApi(1);
    const { get } = client(api);
    stubYouTube(() => json({ items: [] }));
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-07-15T06:59:59Z'));
      expect((await get('/api/playlist/PLone')).status).toBe(200);
      expect((await get('/api/playlist/PLtwo')).status).toBe(429);
      vi.setSystemTime(new Date('2026-07-15T07:00:00Z'));
      expect((await get('/api/playlist/PLtwo')).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it('blends without duplicates and survives a playlist that fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const playlists: Record<string, string[]> = { PLone: ['a', 'b'], PLtwo: ['b', 'c'] };
    stubYouTube(({ url }) => {
      const videoIds = playlists[url.searchParams.get('playlistId') ?? ''];
      return videoIds ? json({ items: videoIds.map(playlistItem) }) : youtubeError(404, 'playlistNotFound');
    });
    const { post } = await signedIn();

    const response = await post('/api/playlists/blend', {
      playlistIds: ['PLone', 'PLgone', 'PLtwo'],
      maxVideos: 2,
      timestamp: 1_800_000_000_000,
    });
    const { blendedPlaylist } = (await response.json()) as {
      blendedPlaylist: { videos: { id: string }[]; totalVideos: number; selectedVideos: number; skippedPlaylists: number };
    };

    expect(response.status).toBe(200);
    expect(blendedPlaylist.totalVideos).toBe(3);
    expect(blendedPlaylist.skippedPlaylists).toBe(1);
    expect(blendedPlaylist.selectedVideos).toBe(2);
    expect(new Set(blendedPlaylist.videos.map((video) => video.id)).size).toBe(2);
  });

  it('reads a playlist once however often the request names it', async () => {
    const calls = stubYouTube(() => json({ items: [playlistItem('a')] }));
    const { post } = await signedIn();

    const response = await post('/api/playlists/blend', { playlistIds: Array(50).fill('PLone') });

    expect(response.status).toBe(200);
    expect(calls).toHaveLength(1);
  });

  it('reports the failure, not "no videos", when the only readable playlists are empty', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stubYouTube(({ url }) =>
      url.searchParams.get('playlistId') === 'PLempty' ? json({ items: [] }) : youtubeError(403, 'quotaExceeded'),
    );
    const { post } = await signedIn();

    const response = await post('/api/playlists/blend', { playlistIds: ['PLempty', 'PLfull'] });

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({
      success: false,
      error: 'The YouTube quota for this app is used up for now. Please try again later.',
    });
  });

  it('blends every playlist the user owns when none are selected', async () => {
    const calls = stubYouTube(({ url }) =>
      isPlaylistInsert(url)
        ? json({ items: [{ id: 'PLone' }, { id: 'PLtwo' }] })
        : json({ items: [playlistItem(url.searchParams.get('playlistId') ?? '')] }),
    );
    const { post } = await signedIn();

    const response = await post('/api/playlists/blend');

    expect(response.status).toBe(200);
    expect(calls.map((call) => call.url.searchParams.get('playlistId'))).toEqual([null, 'PLone', 'PLtwo']);
  });

  it('ends the session when Google rejects the token, even if other playlists still answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stubYouTube(({ url }) =>
      url.searchParams.get('playlistId') === 'PLone'
        ? json({ items: [playlistItem('a')] })
        : youtubeError(401, 'authError', 'Invalid Credentials'),
    );
    const { get, post } = await signedIn();

    const response = await post('/api/playlists/blend', { playlistIds: ['PLone', 'PLtwo'] });

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      success: false,
      error: 'Your Google session expired. Please sign in again.',
    });
    // No cookie header at all: a late answer must not touch the cookie of a login that came after it.
    expect(response.headers.getSetCookie()).toEqual([]);
    expect((await get('/api/auth/profile')).status).toBe(401);
  });

  it('names the used-up quota when nothing could be blended, whatever else failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stubYouTube(({ url }) =>
      url.searchParams.get('playlistId') === 'PLgone' ? youtubeError(404, 'playlistNotFound') : youtubeError(429, ''),
    );
    const { post } = await signedIn();

    const response = await post('/api/playlists/blend', { playlistIds: ['PLgone', 'PLfull'] });

    expect(response.status).toBe(429);
  });

  it('validates blend input', async () => {
    const calls = stubYouTube(() => json({ items: [] }));
    const { post } = await signedIn();

    const responses = await Promise.all([
      post('/api/playlists/blend', { playlistIds: 'PLone' }),
      post('/api/playlists/blend', { playlistIds: ['PLone&mine=true'] }),
      post('/api/playlists/blend', { maxVideos: 5000 }),
      post('/api/playlists/blend', { timestamp: 'now' }),
      // Not an object: taking it for "no options" would blend every playlist.
      post('/api/playlists/blend', ['PLone']),
    ]);

    expect(responses.map((response) => response.status)).toEqual([400, 400, 400, 400, 400]);
    expect(calls).toHaveLength(0);
  });

  it('fills a new playlist one video at a time, in order, skipping unavailable ones', async () => {
    let inFlight = 0;
    let mostInFlight = 0;
    const calls = stubYouTube(async ({ url, body }) => {
      if (isPlaylistInsert(url)) return json({ id: 'PLnew' });

      inFlight += 1;
      mostInFlight = Math.max(mostInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;

      const videoId = insertedVideoId(body);
      return videoId === 'removed0000' ? youtubeError(404, 'videoNotFound') : json({ id: `item-${videoId}` });
    });
    const { post } = await signedIn();

    const response = await post('/api/playlists/create', {
      title: 'Mix ✨',
      videoIds: ['video000001', 'removed0000', 'video000002', 'video000001'],
    });

    expect(await response.json()).toEqual({
      success: true,
      message: 'Playlist created successfully',
      playlist: { id: 'PLnew' },
      addedVideos: 2,
      skippedVideoIds: ['removed0000'],
    });
    expect(calls[0]?.body).toMatchObject({ snippet: { title: 'Mix ✨' }, status: { privacyStatus: 'private' } });
    expect(calls.slice(1).map((call) => insertedVideoId(call.body))).toEqual([
      'video000001',
      'removed0000',
      'video000002',
    ]);
    expect(mostInFlight).toBe(1);
  });

  it('reports what exists when filling the playlist has to stop', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls = stubYouTube(({ url, body }) => {
      if (isPlaylistInsert(url)) return json({ id: 'PLnew' });
      return insertedVideoId(body) === 'video000001'
        ? json({ id: 'item-1' })
        : youtubeError(403, 'quotaExceeded', 'Quota exceeded for project 1234567890');
    });
    const { post } = await signedIn();

    const response = await post('/api/playlists/create', {
      title: 'Mix',
      videoIds: ['video000001', 'video000002', 'video000003'],
    });

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({
      success: false,
      error:
        'The YouTube quota for this app is used up for now. Please try again later. "Mix" was created with 1 of 3 videos.',
      playlist: { id: 'PLnew' },
      addedVideos: 1,
      skippedVideoIds: [],
    });
    // The third video is never attempted: it would hit the same wall.
    expect(calls).toHaveLength(3);
  });

  it('does not report success when the playlist itself rejects every video', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls = stubYouTube(({ url }) =>
      isPlaylistInsert(url) ? json({ id: 'PLnew' }) : youtubeError(404, 'playlistNotFound'),
    );
    const { post } = await signedIn();

    const response = await post('/api/playlists/create', { videoIds: ['video000001', 'video000002'] });

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ success: false, playlist: { id: 'PLnew' }, addedVideos: 0 });
    expect(calls).toHaveLength(2);
  });

  it('does not report success when every video had to be skipped', async () => {
    stubYouTube(({ url }) => (isPlaylistInsert(url) ? json({ id: 'PLnew' }) : youtubeError(404, 'videoNotFound')));
    const { post } = await signedIn();

    const response = await post('/api/playlists/create', { title: 'Mix', videoIds: ['video000001', 'video000002'] });

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      success: false,
      error: 'None of the videos could be added. "Mix" was created with 0 of 2 videos.',
      playlist: { id: 'PLnew' },
      addedVideos: 0,
      skippedVideoIds: ['video000001', 'video000002'],
    });
  });

  it('refuses to save into another account than the page was made for', async () => {
    const calls = stubYouTube(() => json({ id: 'PLnew' }));
    const { post } = await signedIn();

    const response = await post('/api/playlists/create', { accountId: 'someone-else', videoIds: ['video000001'] });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ accountChanged: true });
    expect(calls).toHaveLength(0);
    expect((await post('/api/playlists/create', { accountId: testUser.id, videoIds: ['video000001'] })).status).toBe(200);
  });

  it('does not invite a second attempt when YouTube never confirmed the first', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const timeout = () => {
      throw new DOMException('The operation timed out', 'TimeoutError');
    };
    stubYouTube(timeout);
    const { post } = await signedIn();

    const unconfirmed = await post('/api/playlists/create', { title: 'Mix', videoIds: ['video000001'] });
    expect(unconfirmed.status).toBe(504);
    expect(await unconfirmed.json()).toEqual({
      success: false,
      error: 'YouTube did not confirm that "Mix" was created. Check your YouTube library before you save again.',
      outcomeUnknown: true,
    });

    vi.unstubAllGlobals();
    stubYouTube(({ url }) => (isPlaylistInsert(url) ? json({ id: 'PLnew' }) : timeout()));
    const halfway = await post('/api/playlists/create', { title: 'Mix', videoIds: ['video000001', 'video000002'] });
    expect(((await halfway.json()) as { error: string }).error).toBe(
      'YouTube stopped answering. "Mix" was created with at least 0 of 2 videos.',
    );
  });

  it('rejects a playlist without valid video IDs', async () => {
    const calls = stubYouTube(() => json({ id: 'PLnew' }));
    const { post } = await signedIn();

    const responses = await Promise.all([
      post('/api/playlists/create', {}),
      post('/api/playlists/create', { videoIds: [] }),
      post('/api/playlists/create', { videoIds: ['ok000000001', { $ne: 1 }] }),
    ]);

    expect(responses.map((response) => response.status)).toEqual([400, 400, 400]);
    expect(calls).toHaveLength(0);
  });

  it('rations saved playlists per account', async () => {
    stubYouTube(({ url }) => (isPlaylistInsert(url) ? json({ id: 'PLnew' }) : json({ id: 'item' })));
    const { post } = await signedIn();

    const statuses: number[] = [];
    for (let request = 0; request < 6; request += 1) {
      statuses.push((await post('/api/playlists/create', { videoIds: ['video000001'] })).status);
    }

    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it('validates optional saveId and builds or verifies the exact marker description', async () => {
    const saveId = '550e8400-e29b-41d4-a716-446655440000';
    const expectedDescription = `Created with Pick Me a Few · ${saveId}`;
    const calls = stubYouTube(({ url, method }) =>
      isPlaylistInsert(url) && method === 'POST' ? json({ id: 'PLnew' }) : json({ id: 'item-1' }),
    );
    const { post } = await signedIn();

    const invalid = await Promise.all([
      post('/api/playlists/create', { saveId: 'not-a-uuid', videoIds: ['video000001'] }),
      post('/api/playlists/create', {
        saveId: '00000000-0000-0000-0000-000000000000',
        videoIds: ['video000001'],
      }),
      post('/api/playlists/create', {
        saveId,
        description: `Created with Pick Me a Few - ${saveId}`,
        videoIds: ['video000001'],
      }),
      post('/api/playlists/create', {
        saveId,
        description: 'Created with Pick Me a Few · 660e8400-e29b-41d4-a716-446655440000',
        videoIds: ['video000001'],
      }),
    ]);
    expect(invalid.map((response) => response.status)).toEqual([400, 400, 400, 400]);
    expect(calls).toHaveLength(0);

    // Fresh app instance so the 4 rejected attempts above do not consume the 5/hour save quota.
    const { post: postValid } = await signedIn();
    const built = await postValid('/api/playlists/create', { saveId, title: 'Mix', videoIds: ['video000001'] });
    expect(built.status).toBe(200);
    expect(calls[0]?.body).toMatchObject({ snippet: { description: expectedDescription } });

    const matched = await postValid('/api/playlists/create', {
      saveId,
      title: 'Mix',
      description: expectedDescription,
      videoIds: ['video000001'],
    });
    expect(matched.status).toBe(200);
    expect(calls[2]?.body).toMatchObject({ snippet: { description: expectedDescription } });
  });

  it('recovers an unconfirmed create once via a bounded marker check on timeout or invalid 2xx', async () => {
    const saveId = '550e8400-e29b-41d4-a716-446655440000';
    const marker = `Created with Pick Me a Few · ${saveId}`;
    const recovered = {
      id: 'PLfound',
      status: { privacyStatus: 'private' },
      snippet: { title: 'Mix', description: marker },
      contentDetails: { itemCount: 0 },
    };

    for (const createResult of [
      () => {
        throw new DOMException('The operation timed out', 'TimeoutError');
      },
      () => json({ id: '' }),
    ]) {
      vi.unstubAllGlobals();
      const calls = stubYouTube(({ url, method, body }) => {
        if (isPlaylistInsert(url) && method === 'POST') return createResult();
        if (isPlaylistInsert(url) && method === 'GET') {
          return json({
            items: [
              { id: 'PLother', snippet: { title: 'Mix', description: 'Created with Pick Me a Few' }, contentDetails: { itemCount: 0 } },
              recovered,
            ],
          });
        }
        return json({ id: `item-${insertedVideoId(body)}` });
      });
      const { post } = await signedIn();

      const response = await post('/api/playlists/create', {
        saveId,
        title: 'Mix',
        description: marker,
        videoIds: ['video000001', 'video000002'],
      });

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        success: true,
        message: 'Playlist created successfully',
        playlist: recovered,
        addedVideos: 2,
        skippedVideoIds: [],
      });
      expect(calls.map((call) => `${call.method} ${call.url.pathname.split('/').pop()}`)).toEqual([
        'POST playlists',
        'GET playlists',
        'POST playlistItems',
        'POST playlistItems',
      ]);
      expect(calls[1]?.headers.get('Authorization')).toBe(`Bearer ${testUser.accessToken}`);
      expect(calls[1]?.url.searchParams.get('part')).toContain('status');
      expect(calls.slice(2).map((call) => insertedVideoId(call.body))).toEqual(['video000001', 'video000002']);
    }
  });

  it('keeps outcomeUnknown without writing when the library check finds no exact empty match or fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const saveId = '550e8400-e29b-41d4-a716-446655440000';
    const marker = `Created with Pick Me a Few · ${saveId}`;
    const timeout = () => {
      throw new DOMException('The operation timed out', 'TimeoutError');
    };

    const candidate = {
      id: 'PLmatch',
      snippet: { description: marker },
      contentDetails: { itemCount: 0 },
      status: { privacyStatus: 'private' },
    };
    const scenarios: (() => Response)[] = [
      // Same title and recent timestamp, wrong/substring marker -> must not fuzzy match.
      () =>
        json({
          items: [
            {
              id: 'PLsameTitle',
              snippet: { title: 'Mix', description: 'Created with Pick Me a Few', publishedAt: new Date().toISOString() },
              contentDetails: { itemCount: 0 },
            },
            {
              id: 'PLsubstring',
              snippet: { title: 'Mix', description: `Note: ${marker}` },
              contentDetails: { itemCount: 0 },
            },
          ],
        }),
      () => json({ items: [candidate, { ...candidate, id: 'PLtwo' }] }),
      () => json({ items: [{ ...candidate, contentDetails: { itemCount: 2 } }] }),
      () => json({ items: [{ ...candidate, contentDetails: undefined }] }),
      () => json({ items: [{ ...candidate, status: { privacyStatus: 'public' } }] }),
      () => json({ items: [{ ...candidate, status: undefined }] }),
      // Check itself fails.
      () => youtubeError(503, 'backendError'),
    ];

    for (const listResult of scenarios) {
      vi.unstubAllGlobals();
      const calls = stubYouTube(({ url, method }) =>
        isPlaylistInsert(url) && method === 'POST' ? timeout() : listResult(),
      );
      const { post } = await signedIn();

      const response = await post('/api/playlists/create', {
        saveId,
        title: 'Mix',
        description: marker,
        videoIds: ['video000001', 'video000002'],
      });

      expect(response.status).toBe(504);
      expect(await response.json()).toEqual({
        success: false,
        error: 'YouTube did not confirm that "Mix" was created. Check your YouTube library before you save again.',
        outcomeUnknown: true,
      });
      // Exactly one create and one read-only check; zero repeat creates or item inserts.
      expect(calls.map((call) => `${call.method} ${call.url.pathname.split('/').pop()}`)).toEqual([
        'POST playlists',
        'GET playlists',
      ]);
    }
  });

  it('does not query the library on unconfirmed create for legacy no-saveId clients', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls = stubYouTube(() => json({}));
    const { post } = await signedIn();

    const response = await post('/api/playlists/create', { title: 'Mix', videoIds: ['video000001'] });

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      success: false,
      error: 'YouTube did not confirm that "Mix" was created. Check your YouTube library before you save again.',
      outcomeUnknown: true,
    });
    expect(calls).toHaveLength(1);
  });

  it('stops on undocumented failedPrecondition and preserves partial results', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls = stubYouTube(({ url, body }) => {
      if (isPlaylistInsert(url)) return json({ id: 'PLnew' });
      const videoId = insertedVideoId(body);
      if (videoId === 'video000001') return json({ id: 'item-1' });
      if (videoId === 'removed0000') return youtubeError(404, 'videoNotFound');
      return youtubeError(400, 'failedPrecondition', 'Precondition check failed');
    });
    const { post } = await signedIn();

    const response = await post('/api/playlists/create', {
      title: 'Mix',
      videoIds: ['video000001', 'removed0000', 'video000002', 'video000003'],
    });

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      success: false,
      error: 'YouTube could not add the remaining videos. "Mix" was created with 1 of 4 videos.',
      playlist: { id: 'PLnew' },
      addedVideos: 1,
      skippedVideoIds: ['removed0000'],
    });
    // Stops at video000002; video000003 is never attempted.
    expect(calls.slice(1).map((call) => insertedVideoId(call.body))).toEqual([
      'video000001',
      'removed0000',
      'video000002',
    ]);
  });

  it('stops conservatively without counting or repeating when a video insert lacks confirmation', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls = stubYouTube(({ url, body }) => {
      if (isPlaylistInsert(url)) return json({ id: 'PLnew' });
      return insertedVideoId(body) === 'video000001' ? json({ id: 'item-1' }) : json({});
    });
    const { post } = await signedIn();

    const response = await post('/api/playlists/create', {
      title: 'Mix',
      videoIds: ['video000001', 'video000002', 'video000003'],
    });

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      success: false,
      error: 'YouTube stopped answering. "Mix" was created with at least 1 of 3 videos.',
      playlist: { id: 'PLnew' },
      addedVideos: 1,
      skippedVideoIds: [],
    });
    // Does not repeat video000002 or attempt video000003.
    expect(calls.slice(1).map((call) => insertedVideoId(call.body))).toEqual(['video000001', 'video000002']);
  });
});
