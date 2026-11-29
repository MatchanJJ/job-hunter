// Saves scrubbed real pages as parser fixtures: 1 search page + first 2 job pages (3 GETs, 5 s apart).
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const BASE = 'https://www.onlinejobs.ph';
const OUT = new URL('../packages/core/test/fixtures/', import.meta.url);
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Separator-formatted or 09xx/+63 numbers; digit-count check keeps dates and bare job ids intact.
const PHONE = /\+?\(?\d[\d\s().-]{8,}\d/g;

function scrub(html: string, stats = { emails: 0, phones: 0 }): string {
  return html
    .replace(EMAIL, () => {
      stats.emails++;
      return 'redacted@example.com';
    })
    .replace(PHONE, (m) => {
      if (
        /^\d{4}-\d\d-\d\d/.test(m) ||
        m.replace(/\D/g, '').length < 10 ||
        !/[\s().+-]/.test(m.trim())
      )
        return m;
      stats.phones++;
      return '<redacted:phone>';
    });
}

async function get(url: string, ua: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': ua } });
  console.log(res.status, url);
  if (!res.ok)
    throw new Error(`HTTP ${res.status} for ${url}; stopping, not retrying`);
  return res.text();
}

async function main() {
  const ua = process.env.CRAWL_USER_AGENT;
  const keyword = process.argv[2];
  if (!ua) throw new Error('CRAWL_USER_AGENT is not set');
  if (!keyword) throw new Error('usage: save-fixtures.ts <keyword>');
  const stats = { emails: 0, phones: 0 };
  mkdirSync(OUT, { recursive: true });
  const save = (name: string, html: string) =>
    writeFileSync(new URL(name, OUT), scrub(html, stats));

  const search = await get(
    `${BASE}/jobseekers/jobsearch?jobkeyword=${encodeURIComponent(keyword)}`,
    ua,
  );
  const links = [
    ...new Set(
      [
        ...search.matchAll(
          /\/jobseekers\/job\/[A-Za-z0-9-]*?-?\d{5,}(?=["'?#])/g,
        ),
      ].map((m) => m[0]),
    ),
  ].slice(0, 2);
  if (links.length < 2)
    throw new Error('no job links on search page (challenge page?); stopping');
  save(`search-${keyword}.html`, search);
  for (const [i, link] of links.entries()) {
    await sleep(5000);
    save(`job-${i + 1}.html`, await get(BASE + link, ua));
  }
  console.log(`scrubbed ${stats.emails} emails, ${stats.phones} phones`);
}

await main();
