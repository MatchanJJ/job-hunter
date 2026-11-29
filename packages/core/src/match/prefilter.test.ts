import { describe, expect, it } from 'vitest';
import { prefilter } from './prefilter';

const job = {
  title: 'Developer',
  skills: null,
  description: null,
  keywordsHit: [] as string[],
};

describe('prefilter', () => {
  it('matches via keywords_hit', () => {
    expect(
      prefilter(
        { ...job, keywordsHit: ['React'] },
        { keywords: ['react'], excludeTerms: [] },
      ),
    ).toBe(true);
  });

  it('matches keyword in description case-insensitively', () => {
    expect(
      prefilter(
        { ...job, description: 'We use REACT daily' },
        { keywords: ['react'], excludeTerms: [] },
      ),
    ).toBe(true);
  });

  it('exclude term in title rejects even if keyword matches', () => {
    expect(
      prefilter(
        { ...job, title: 'Sales Rep (React)' },
        { keywords: ['react'], excludeTerms: ['sales'] },
      ),
    ).toBe(false);
  });

  it('exclude only checks title', () => {
    expect(
      prefilter(
        { ...job, title: 'React Dev', description: 'works with sales team' },
        { keywords: ['react'], excludeTerms: ['sales'] },
      ),
    ).toBe(true);
  });

  it('no keyword anywhere → false', () => {
    expect(
      prefilter(
        { ...job, title: 'Plumber', skills: 'pipes' },
        { keywords: ['react'], excludeTerms: [] },
      ),
    ).toBe(false);
  });
});
