import { describe, expect, it } from 'vitest';
import { playlistIdFrom } from './youtube';

describe('playlistIdFrom', () => {
  it.each([
    ' PL-abc_123 ',
    'youtube.com/playlist?list=PL-abc_123&si=ignored',
    'https://www.youtube.com/watch?v=video&list=PL-abc_123&index=9',
    'https://youtu.be/video?list=PL-abc_123',
    'https://music.youtube.com/playlist?list=PL-abc_123',
    'https://m.youtube.com/watch?list=PL-abc_123#top',
  ])('extracts only the playlist ID from %s', input => {
    expect(playlistIdFrom(input)).toBe('PL-abc_123');
  });

  it.each(['', ' ', 'https://youtu.be/video', 'https://notyoutube.com/?list=PLabc',
    'https://youtube.com.example.net/?list=PLabc', 'youtube.com?list=bad%2Fid', 'x'.repeat(129), 'PLabc&t=3',
  ])('rejects %s', input => {
    expect(playlistIdFrom(input)).toBeNull();
  });
});
