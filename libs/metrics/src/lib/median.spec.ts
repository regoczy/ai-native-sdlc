import { describe, expect, it } from 'vitest';
import { median } from './median';

describe('median', () => {
  it('gives the middle value of an odd number of values', () => {
    expect(median([7, 1, 3])).toBe(3);
  });

  it('gives the mean of the two middle values of an even number of values', () => {
    expect(median([10, 1, 4, 2])).toBe(3);
  });

  it('gives the only value of a list of one', () => {
    expect(median([12.5])).toBe(12.5);
  });

  it('sorts numerically, not as text', () => {
    expect(median([100, 9, 20])).toBe(20);
  });

  it('does not change the list', () => {
    const values = [3, 1, 2];
    median(values);
    expect(values).toEqual([3, 1, 2]);
  });

  it('throws for an empty list', () => {
    expect(() => median([])).toThrow(RangeError);
  });
});
