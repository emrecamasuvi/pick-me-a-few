import type { YouTubeThumbnails } from '../../../shared/youtube';
import { FALLBACK_THUMBNAIL, thumbnail } from '../config/youtube';

export default function Thumbnail({ images, featured = false }: { images?: YouTubeThumbnails; featured?: boolean }) {
  const large = featured && (images?.maxres?.url || images?.standard?.url || images?.high?.url);
  return (
    <img src={large || thumbnail(images)} alt="" loading={featured ? 'eager' : 'lazy'} referrerPolicy="no-referrer"
      onError={event => { event.currentTarget.src = FALLBACK_THUMBNAIL; }} />
  );
}
