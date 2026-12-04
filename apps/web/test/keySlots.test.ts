import { describe, expect, it } from 'vitest';
import { keySlots } from '../src/lib/keySlots';

describe('keySlots: where each required key is saved', () => {
  it('a new user saves Groq as main and Gemini as backup', () => {
    expect(keySlots([])).toEqual([
      { provider: 'groq', priority: 1, last4: null },
      { provider: 'gemini', priority: 2, last4: null },
    ]);
  });

  it('an existing Gemini main key keeps its slot; Groq takes the free one', () => {
    // Saving Groq into slot 1 here would delete the stored Gemini key.
    expect(
      keySlots([{ provider: 'gemini', priority: 1, last4: 'z9y8' }]),
    ).toEqual([
      { provider: 'groq', priority: 2, last4: null },
      { provider: 'gemini', priority: 1, last4: 'z9y8' },
    ]);
  });

  it('reports both saved keys', () => {
    expect(
      keySlots([
        { provider: 'groq', priority: 1, last4: 'a1b2' },
        { provider: 'gemini', priority: 2, last4: 'z9y8' },
      ]),
    ).toEqual([
      { provider: 'groq', priority: 1, last4: 'a1b2' },
      { provider: 'gemini', priority: 2, last4: 'z9y8' },
    ]);
  });
});
