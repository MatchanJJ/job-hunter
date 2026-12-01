import { describe, expect, it } from 'vitest';
import { PROFILE_TEMPLATE, ProfileInput } from './input';

const base = {
  profileText: 'I am a student looking for part-time work.',
  keywords: ['react'],
  excludeTerms: [],
  minScore: 75,
};

describe('ProfileInput', () => {
  it('dedupes and normalizes keywords', () => {
    const r = ProfileInput.parse({
      ...base,
      keywords: ['  React ', 'react', 'Next   JS'],
      excludeTerms: [' Cold  Calling', 'cold calling', ''],
    });
    expect(r.keywords).toEqual(['react', 'next js']);
    expect(r.excludeTerms).toEqual(['cold calling']);
  });

  it('rejects 6 keywords', () => {
    const r = ProfileInput.safeParse({
      ...base,
      keywords: ['a', 'b', 'c', 'd', 'e', 'f'],
    });
    expect(r.success).toBe(false);
  });

  it('rejects min 40', () => {
    expect(ProfileInput.safeParse({ ...base, minScore: 40 }).success).toBe(
      false,
    );
  });

  it("template is the brief's text", () => {
    expect(PROFILE_TEMPLATE).toBe(
      "I'm a [course/year] at [school]. Skills: [your stack]. Projects: [1–3 projects]. Available [X] hours/week, [days/times, PH time]. Looking for: [remote part-time / internship / junior] roles in [areas]. Minimum pay: [amount]. Not interested in: [e.g. cold calling, data entry].",
    );
  });
});
