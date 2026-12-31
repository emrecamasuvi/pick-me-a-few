import { describe, expect, it } from 'vitest';
import { shuffle } from './arrayUtils.ts';

const numbers = Array.from({ length: 50 }, (_, index) => index);

describe('shuffle', () => {
  it('returns a permutation and leaves the input alone', () => {
    const input = [...numbers];
    const result = shuffle(input);

    expect(input).toEqual(numbers);
    expect([...result].sort((a, b) => a - b)).toEqual(numbers);
  });

  it('is repeatable for a seed and differs between seeds', () => {
    const seed = Date.parse('2026-12-31T12:00:00Z');

    expect(shuffle(numbers, seed)).toEqual(shuffle(numbers, seed));
    expect(shuffle(numbers, seed)).not.toEqual(shuffle(numbers, seed + 1));
  });

  it('still shuffles with a seed of zero', () => {
    expect(shuffle(numbers, 0)).not.toEqual(numbers);
  });
});
