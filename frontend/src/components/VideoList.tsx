import type { YouTubeThumbnails } from '../../../shared/youtube';
import { watchUrl } from '../config/youtube';
import Thumbnail from './Thumbnail';
import Icon from './Icon';
import styles from './VideoList.module.css';

export interface Video {
  id: string;
  title: string;
  thumbnails?: YouTubeThumbnails;
  channel?: string;
  description?: string;
}

interface VideoListProps {
  videos: Video[];
  start?: number;
  heading?: 'h2' | 'h3';
}

export default function VideoList({ videos, start = 1, heading: Heading = 'h3' }: VideoListProps) {
  return (
    <ol start={start} className={styles.videos}>
      {videos.map(({ id, title, channel, description, thumbnails }, index) => (
        <li key={`${id}-${index}`}>
          <span className={styles.number} aria-hidden="true">{String(start + index).padStart(2, '0')}</span>
          <Thumbnail images={thumbnails} />
          <div>
            <Heading className={styles.title}>
              {id ? (
                <a href={watchUrl(id)} target="_blank" rel="noopener noreferrer">
                  {title} <Icon name="external" />
                </a>
              ) : title}
            </Heading>
            {channel && <p>{channel}</p>}
            {description && (
              <details>
                <summary>Description</summary>
                <p>{description}</p>
              </details>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
