export type SearchHit = { id: string; url: string; title: string };

const BASE = 'https://www.onlinejobs.ph/jobseekers/job/';
const LINK = /\/jobseekers\/job\/([A-Za-z0-9-]*?)-?(\d{5,})(?=["'?#])/g;

export function parseSearchPage(html: string): SearchHit[] {
  const seen = new Set<string>();
  const hits: SearchHit[] = [];
  for (const [, slug = '', num = ''] of html.matchAll(LINK)) {
    if (seen.has(num)) continue;
    seen.add(num);
    hits.push({
      id: `ojph_${num}`,
      url: `${BASE}${slug ? `${slug}-` : ''}${num}`,
      title: slug ? slug.replace(/-/g, ' ') : '(see listing)',
    });
  }
  return hits;
}
