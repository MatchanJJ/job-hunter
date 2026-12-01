/** Global Constraint: one collect searches at most this many keywords. */
export const COLLECT_KEYWORD_CAP = 25;

export type KeywordInput = { userId: string; keywords: string[] };

export function normalizeKeyword(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** n items starting at (i*n) mod len, wrapping; all items once when n >= len. */
export function rotate<T>(list: T[], n: number, i: number): T[] {
  const len = list.length;
  if (len === 0) return [];
  const start = (i * n) % len;
  const count = Math.min(n, len);
  return Array.from({ length: count }, (_, k) => list[(start + k) % len] as T);
}

/** Union of keywords, ordered by number of distinct users (desc), then alphabetically. */
function ranked(perUser: string[][]): string[] {
  const counts = new Map<string, number>();
  for (const kws of perUser)
    for (const k of kws) counts.set(k, (counts.get(k) ?? 0) + 1);
  return [...counts.keys()].sort(
    (x, y) => counts.get(y)! - counts.get(x)! || (x < y ? -1 : x > y ? 1 : 0),
  );
}

function lists(inputs: KeywordInput[]): { a: string[]; b: string[] } {
  const users = inputs.map((u) => [
    ...new Set(u.keywords.map(normalizeKeyword).filter(Boolean)),
  ]);
  const a = ranked(users.map((k) => k.slice(0, 2)));
  const inA = new Set(a);
  const b = ranked(users.map((k) => k.slice(2).filter((x) => !inA.has(x))));
  return { a, b };
}

export function planKeywords(
  inputs: KeywordInput[],
  cap: number,
  runIndex: number,
): string[] {
  const { a, b } = lists(inputs);
  if (a.length >= cap) return rotate(a, cap, runIndex);
  return [...a, ...rotate(b, cap - a.length, runIndex)];
}

/** `Infinity` = not searched while the shared list is full. */
export function keywordFrequency(
  inputs: KeywordInput[],
  cap: number,
): Map<string, 'daily' | number> {
  const { a, b } = lists(inputs);
  const out = new Map<string, 'daily' | number>();
  const mark = (list: string[], slots: number) => {
    const days = slots > 0 ? Math.ceil(list.length / slots) : Infinity;
    for (const k of list) out.set(k, days <= 1 ? 'daily' : days);
  };
  mark(a, cap);
  mark(b, cap - a.length);
  return out;
}
