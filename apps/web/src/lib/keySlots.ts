type Provider = 'groq' | 'gemini';
type Saved = { provider: Provider; priority: number; last4: string };
export type KeySlot = {
  provider: Provider;
  priority: 1 | 2;
  last4: string | null;
};

/**
 * Both keys are required: Groq and Gemini. A stored key keeps its slot; a missing one takes
 * the free slot (Groq prefers 1). Saving into a taken slot would replace the other provider's key.
 */
export function keySlots(saved: Saved[]): KeySlot[] {
  const taken = new Set(saved.map((k) => k.priority));
  return (['groq', 'gemini'] as const).map((provider, i) => {
    const k = saved.find((s) => s.provider === provider);
    if (k) return { provider, priority: k.priority as 1 | 2, last4: k.last4 };
    const preferred = (i + 1) as 1 | 2;
    const priority = taken.has(preferred)
      ? ((3 - preferred) as 1 | 2)
      : preferred;
    taken.add(priority);
    return { provider, priority, last4: null };
  });
}
