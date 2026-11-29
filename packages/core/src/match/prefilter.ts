import { normalizeKeyword } from '../keywords/plan';

export function prefilter(
  job: {
    title: string;
    skills: string | null;
    description: string | null;
    keywordsHit: string[];
  },
  p: { keywords: string[]; excludeTerms: string[] },
): boolean {
  const title = normalizeKeyword(job.title);
  if (
    p.excludeTerms
      .map(normalizeKeyword)
      .some((t) => t !== '' && title.includes(t))
  )
    return false;
  const keywords = p.keywords.map(normalizeKeyword).filter((k) => k !== '');
  const hits = new Set(job.keywordsHit.map(normalizeKeyword));
  const texts = [
    title,
    normalizeKeyword(job.skills ?? ''),
    normalizeKeyword(job.description ?? ''),
  ];
  return keywords.some((k) => hits.has(k) || texts.some((t) => t.includes(k)));
}
