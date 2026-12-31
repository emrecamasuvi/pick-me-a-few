/**
 * Shuffles an array using the Fisher-Yates algorithm
 * @param array The array to shuffle
 * @param seed Optional seed: the same seed always produces the same order
 * @returns A new shuffled array
 */
export function shuffle<T>(array: readonly T[], seed?: number): T[] {
  const result = [...array];
  const random = seed === undefined ? Math.random : seedRandom(seed);

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j] as T, result[i] as T];
  }

  return result;
}

/**
 * Seeded random number generator (xorshift32)
 * @returns A function that returns a random number in [0, 1)
 */
function seedRandom(seed: number): () => number {
  // xorshift works on 32-bit integers and never leaves a zero state.
  let state = Math.trunc(seed) | 0 || 0x9e3779b9;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
}
