import { useState } from 'react';
import dolomites from '../assets/dolomites.webp';
import tokyo from '../assets/tokyo.webp';
import vinyl from '../assets/vinyl.webp';
import { watchUrl } from '../config/youtube';
import Icon from './Icon';
import styles from './SampleMix.module.css';

const sample = [
  { id: 'djldGrhYFdo', title: 'Silent Hiking in the Dolomites', channel: 'Nicholas Eager', duration: '21:34', cover: dolomites },
  { id: 'bw4YmbAKocM', title: 'How Do Vinyl Records Work?', channel: 'BBC Earth Science', duration: '4:47', cover: vinyl },
  { id: 'SFqD2it8X9Q', title: 'The Two Faces of Tokyo', channel: 'Myck Bambalan', duration: '11:51', cover: tokyo },
];

export default function SampleMix() {
  const [cards, setCards] = useState(sample);
  const [front, left, right] = cards;

  function shuffle() {
    // Either card behind the current one can come forward. Always show a new video.
    setCards(Math.random() < .5 ? [left, right, front] : [right, front, left]);
  }

  return (
    <section aria-label="Sample mix" className={styles.sample}>
      <div className={styles.stack}>
        <svg className={styles.rays} viewBox="0 0 68 65" aria-hidden="true">
          <path d="M6 34Q10 18 17 4M25 42 53 17M34 60 63 50" />
        </svg>
        <div className={styles.left}>
          <img src={left.cover} alt="" />
          <button type="button" onClick={() => setCards([left, right, front])}
            aria-label={`Preview ${left.title}`} />
        </div>
        <div className={styles.right}>
          <img src={right.cover} alt="" />
          <button type="button" onClick={() => setCards([right, front, left])}
            aria-label={`Preview ${right.title}`} />
        </div>
        <div aria-live="polite" aria-atomic="true" className={styles.top}>
          <a className={styles.card} key={front.id} href={watchUrl(front.id)}
            target="_blank" rel="noopener noreferrer" aria-description="Opens on YouTube in a new tab">
            <span className={styles.cover}>
              <img src={front.cover} alt="" />
              <span className={styles.duration}>{front.duration}</span>
            </span>
            <span className={styles.details}>
              <span className={styles.play}><Icon name="play" /></span>
              <span>
                <strong>{front.title}</strong>
                <span>{front.channel}</span>
              </span>
            </span>
          </a>
        </div>
      </div>
      <button type="button" className={styles.shuffle} onClick={shuffle}>
        <Icon name="shuffle" /> Shuffle sample
      </button>
    </section>
  );
}
