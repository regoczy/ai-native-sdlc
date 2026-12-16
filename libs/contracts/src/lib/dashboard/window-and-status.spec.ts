import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WINDOW_DAYS,
  statusForSampleSize,
  windowDaysFromQuery,
} from './window-and-status';

describe('windowDaysFromQuery', () => {
  it.each([
    ['7', 7],
    ['30', 30],
    ['90', 90],
  ])('reads window=%s as %d days', (text, days) => {
    expect(windowDaysFromQuery(text)).toBe(days);
  });

  it('gives the default window when the value is missing', () => {
    expect(windowDaysFromQuery(undefined)).toBe(DEFAULT_WINDOW_DAYS);
    expect(DEFAULT_WINDOW_DAYS).toBe(30);
  });

  it.each([
    ['another number of days', '14'],
    ['an empty value', ''],
    ['a number instead of text', 30],
    ['a repeated parameter', ['7', '30']],
    ['a value with spaces', ' 30'],
    ['null', null],
  ])('rejects %s', (_case, value) => {
    expect(windowDaysFromQuery(value)).toBeUndefined();
  });
});

describe('statusForSampleSize', () => {
  it.each([
    [0, 'no_data'],
    [1, 'insufficient_data'],
    [4, 'insufficient_data'],
    [5, 'ok'],
    [120, 'ok'],
  ])('gives sample size %d the status %s', (sampleSize, status) => {
    expect(statusForSampleSize(sampleSize)).toBe(status);
  });
});
