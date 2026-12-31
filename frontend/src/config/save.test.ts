import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkLibrary, saveMix } from './save';

const accountId = 'test-user';
const title = 'Sunday mix';
const saveId = 'ed18829b-7e49-44f2-8a82-4395b4def006';
const match = { id: 'PLnew', snippet: { title, description: `Created with Pick Me a Few · ${saveId}` } };
const save = () => saveMix(accountId, title, ['video001', 'video002']);

afterEach(() => vi.unstubAllGlobals());

describe('saving a mix', () => {
  it('binds the save to the account, preserves order and reports skipped videos', async () => {
    const request = vi.fn().mockResolvedValue(Response.json({
      playlist: match, addedVideos: 1, skippedVideoIds: ['video002'],
    }));
    vi.stubGlobal('fetch', request);
    const result = await save();
    expect(result).toMatchObject({ kind: 'saved', playlistId: match.id });
    expect(result.message).toContain('Skipped 1 unavailable video');
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({
      title, accountId, videoIds: ['video001', 'video002'], saveId: expect.stringMatching(/^[a-f0-9-]{36}$/),
    });
    expect(request).toHaveBeenCalledOnce();
  });

  it('shows an existing playlist even if the session ended mid-save', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ error: 'Only one video added', playlist: match }, { status: 401 }));
    expect(await save()).toMatchObject({ kind: 'partial', playlistId: match.id });
  });

  it('requires a new sign-in for a definite 401 before creation', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ error: 'Expired' }, { status: 401 }));
    await expect(save()).rejects.toMatchObject({ status: 401 });
  });

  it('distinguishes an account switch from an unrelated YouTube conflict', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ error: 'Account changed', accountChanged: true }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ error: 'Playlist limit reached' }, { status: 409 }));
    vi.stubGlobal('fetch', request);
    expect(await save()).toMatchObject({ kind: 'accountChanged' });
    expect(await save()).toMatchObject({ kind: 'failed' });
  });

  it('explains why a library check cannot be completed after switching accounts or signing out', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ accountId: 'another', items: [match] }))
      .mockResolvedValueOnce(Response.json({ error: 'Expired' }, { status: 401 }));
    vi.stubGlobal('fetch', request);
    expect(await checkLibrary(accountId, saveId)).toMatchObject({
      kind: 'unknown', message: expect.stringContaining('account changed'),
    });
    expect(await checkLibrary(accountId, saveId)).toMatchObject({
      kind: 'unknown', message: expect.stringContaining('session expired'),
    });
  });

  it('checks the library once after a lost response, without repeating the POST', async () => {
    const request = vi.fn()
      .mockRejectedValueOnce(new TypeError('Offline'))
      .mockResolvedValueOnce(Response.json({ accountId, items: [match] }));
    vi.stubGlobal('crypto', { randomUUID: () => saveId });
    vi.stubGlobal('fetch', request);
    expect(await save()).toMatchObject({ kind: 'partial', playlistId: match.id });
    expect(request.mock.calls.map(([, init]) => init.method ?? 'GET')).toEqual(['POST', 'GET']);
  });

  it('blocks another save even if the library is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Offline')));
    expect(await save()).toMatchObject({ kind: 'unknown' });
  });

  it('treats a proxy timeout as an unknown write, even with a 4xx status', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(new Response('Request timeout', { status: 408 }))
      .mockResolvedValueOnce(Response.json({ accountId, items: [] }));
    vi.stubGlobal('fetch', request);
    expect(await save()).toMatchObject({ kind: 'unknown' });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('lets the user recheck after the server already checked an uncertain create', async () => {
    const request = vi.fn().mockResolvedValue(Response.json({ outcomeUnknown: true }, { status: 504 }));
    vi.stubGlobal('fetch', request);
    expect(await save()).toMatchObject({ kind: 'unknown' });
    expect(request).toHaveBeenCalledOnce();
  });

  it.each([
    { accountId, items: [{ ...match, snippet: { title } }] },
    { accountId, items: [match, match] },
    { accountId: 'other', items: [match] },
  ])('declines ambiguous matches or a different account', async library => {
    vi.stubGlobal('fetch', async () => Response.json(library));
    expect(await checkLibrary(accountId, saveId)).toMatchObject({ kind: 'unknown' });
  });
});
