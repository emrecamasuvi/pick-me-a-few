import { afterEach, describe, expect, it, vi } from 'vitest';
import { json, stubYouTube, youtubeError } from '../testing.ts';
import { addVideoToPlaylist, createPlaylist, listPlaylistItems, listPlaylistVideos, YouTubeApiError } from './youtube.ts';

afterEach(() => vi.unstubAllGlobals());

describe('youtube service', () => {
  it('sends the API key as a header and never in the URL', async () => {
    const calls = stubYouTube(() => json({ items: [] }));

    await listPlaylistItems('PL123', { apiKey: 'server-key' });

    expect(calls[0]?.headers.get('X-Goog-Api-Key')).toBe('server-key');
    expect(calls[0]?.url.href).not.toContain('server-key');
  });

  it('encodes IDs so they cannot add parameters to the upstream request', async () => {
    const calls = stubYouTube(() => json({ items: [] }));

    await listPlaylistItems('PL123&mine=true', { accessToken: 'token' });

    expect(calls[0]?.url.searchParams.get('playlistId')).toBe('PL123&mine=true');
    expect(calls[0]?.url.searchParams.has('mine')).toBe(false);
  });

  it('rejects with the upstream status, reason and message', async () => {
    stubYouTube(() => youtubeError(403, 'quotaExceeded', 'Quota exceeded'));

    await expect(listPlaylistItems('PL123', { accessToken: 'token' })).rejects.toMatchObject({
      name: 'YouTubeApiError',
      status: 403,
      reason: 'quotaExceeded',
      message: 'Quota exceeded',
    });
  });

  it('ignores reason codes that do not look like reason codes', async () => {
    const malformed = [{ toString: 1 }, 'has spaces and a\nnewline', 42, null];

    for (const reason of malformed) {
      stubYouTube(() => json({ error: { message: { nested: true }, errors: [{ reason }] } }, 400));
      const error = await listPlaylistItems('PL123', { accessToken: 'token' }).catch((thrown: unknown) => thrown);
      expect(error).toMatchObject({ status: 400, reason: undefined, message: 'YouTube API returned status 400' });
    }
  });

  it('reports upstream outages as a bad gateway, even when the body is not JSON', async () => {
    stubYouTube(() => new Response('<html>Service Unavailable</html>', { status: 503 }));

    await expect(listPlaylistItems('PL123', { accessToken: 'token' })).rejects.toMatchObject({ status: 502 });
  });

  it('maps a timeout to 504 and a network failure to 502', async () => {
    stubYouTube(() => Promise.reject(new DOMException('The operation timed out', 'TimeoutError')));
    await expect(listPlaylistItems('PL123', { accessToken: 'token' })).rejects.toMatchObject({ status: 504 });

    // The timeout can also strike after the headers, while the body is still arriving.
    const stalledBody = new ReadableStream({
      start: (controller) => controller.error(new DOMException('The operation timed out', 'TimeoutError')),
    });
    stubYouTube(() => new Response(stalledBody));
    await expect(listPlaylistItems('PL123', { accessToken: 'token' })).rejects.toMatchObject({ status: 504 });

    stubYouTube(() => Promise.reject(new TypeError('fetch failed')));
    const error = await listPlaylistItems('PL123', { accessToken: 'token' }).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(YouTubeApiError);
    expect(error).toMatchObject({ status: 502 });
  });

  it('drops private, deleted and thumbnail-less items', async () => {
    const thumbnails = { medium: { url: 'https://i.ytimg.com/vi/a/mqdefault.jpg' } };
    const item = (videoId: string, title: string, withThumbnails = true) => ({
      id: `item-${videoId}`,
      snippet: { title, resourceId: { videoId }, thumbnails: withThumbnails ? thumbnails : {} },
    });
    stubYouTube(() =>
      json({
        items: [
          item('a', 'Kept'),
          item('b', 'Private video'),
          item('c', 'Deleted video'),
          item('d', 'No thumbnails', false),
          { id: 'item-e', snippet: { title: 'No video ID', thumbnails } },
        ],
      }),
    );

    const videos = await listPlaylistVideos('PL123', 'token');

    expect(videos.map((video) => video.id)).toEqual(['a']);
    expect(videos[0]).toMatchObject({ title: 'Kept', description: '', playlistId: 'PL123' });
  });

  it('rejects a 2xx playlist creation without a valid playlist ID', async () => {
    for (const bad of [{}, { id: '' }, { id: 'PLbad&x=1' }, { id: 123 }, [], 'PL123']) {
      stubYouTube(() => json(bad));
      await expect(
        createPlaylist('token', { title: 'Mix', description: 'Created with Pick Me a Few' }),
      ).rejects.toMatchObject({ name: 'YouTubeApiError', status: 502 });
    }
  });

  it('rejects a 2xx video insert without a matching confirmation', async () => {
    for (const bad of [
      {},
      { id: '' },
      { id: '   ' },
      [],
      { id: 'item-1', snippet: { playlistId: 'PLother', resourceId: { videoId: 'video000001' } } },
      { id: 'item-1', snippet: { playlistId: 'PL123', resourceId: { videoId: 'other000001' } } },
    ]) {
      stubYouTube(() => json(bad));
      await expect(addVideoToPlaylist('token', 'PL123', 'video000001')).rejects.toMatchObject({
        name: 'YouTubeApiError',
        status: 502,
      });
    }

    stubYouTube(() =>
      json({ id: 'item-1', snippet: { playlistId: 'PL123', resourceId: { videoId: 'video000001' } } }),
    );
    await expect(addVideoToPlaylist('token', 'PL123', 'video000001')).resolves.toBeUndefined();
  });
});
