import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { useApi } from '../hooks/useApi';
import BlendedPlaylist from './BlendedPlaylist';

vi.mock('../hooks/useApi', () => ({ useApi: vi.fn() }));

function renderPicks(count: number) {
  const videos = Array.from({ length: count }, (_, i) => ({ id: `video${i}`, title: `Pick ${i + 1}` }));
  vi.mocked(useApi).mockReturnValue({
    data: { blendedPlaylist: { videos, totalVideos: count, skippedPlaylists: 0 } },
    loading: false,
    error: null,
  });
  const user = { id: 'test', displayName: 'Alex' };
  return renderToStaticMarkup(
    <MemoryRouter>
      <Routes>
        <Route element={<Outlet context={{ user }} />}>
          <Route index element={<BlendedPlaylist />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('initial picks', () => {
  it('offers only the first video to watch, ahead of shuffle and save', () => {
    const page = renderPicks(5);
    expect(page.match(/https:\/\/www\.youtube\.com\/watch\?v=video\d/g)).toEqual(['https://www.youtube.com/watch?v=video0']);
    expect(page).toContain('Watch on YouTube');
    expect(page).toContain('4 more videos');
    expect(page.indexOf('Watch on YouTube')).toBeLessThan(page.indexOf('Shuffle again'));
    expect(page.indexOf('Watch on YouTube')).toBeLessThan(page.indexOf('Save playlist'));
    expect(page).toContain('Saves all 5 videos');
  });

  it('omits the queue and shuffle when the library only has one video', () => {
    const page = renderPicks(1);
    expect(page).toContain('Watch on YouTube');
    expect(page).not.toContain('more video');
    expect(page).not.toContain('Shuffle again');
    expect(page).toContain('Saves this video');
  });
});
