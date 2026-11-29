import { describe, expect, it } from 'vitest';
import {
  keywordFrequency,
  normalizeKeyword,
  planKeywords,
  rotate,
} from './plan';

const u1 = { userId: 'u1', keywords: ['React', 'python', 'flutter'] };
const u2 = { userId: 'u2', keywords: ['react', 'Next.js'] };
const four = ['a', 'b', 'c', 'd'].map((k) => ({ userId: k, keywords: [k] }));

describe('keyword plan', () => {
  it('normalizes', () => {
    expect(normalizeKeyword('  React   JS ')).toBe('react js');
  });

  it('always-set first', () => {
    expect(planKeywords([u1, u2], 25, 0)).toEqual([
      'react',
      'next.js',
      'python',
      'flutter',
    ]);
  });

  it('cap cuts B, never A', () => {
    expect(planKeywords([u1, u2], 3, 0)).toEqual([
      'react',
      'next.js',
      'python',
    ]);
  });

  it('rotates A when A exceeds cap', () => {
    expect(planKeywords(four, 3, 0)).toEqual(['a', 'b', 'c']);
    expect(planKeywords(four, 3, 1)).toEqual(['d', 'a', 'b']);
  });

  it('rotate no dupes when n >= len', () => {
    const r = rotate(['x', 'y'], 5, 3);
    expect([...r].sort()).toEqual(['x', 'y']);
  });

  it('frequency', () => {
    const rotating = keywordFrequency(four, 3);
    expect(rotating.get('a')).toBeGreaterThan(1);
    const uncapped = keywordFrequency([u1, u2], 25);
    expect([...uncapped.values()].every((v) => v === 'daily')).toBe(true);
  });

  it('frequency is Infinity for B while A fills the cap', () => {
    const f = keywordFrequency([u1, u2], 3);
    expect(f.get('react')).toBe('daily');
    expect(f.get('flutter')).toBe(Infinity);
  });
});
