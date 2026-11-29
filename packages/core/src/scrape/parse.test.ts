import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseJobPage } from './parseJobPage';
import { parseSearchPage } from './parseSearchPage';

const fixture = (name: string) =>
  readFileSync(new URL(`../../test/fixtures/${name}`, import.meta.url), 'utf8');

describe('parseSearchPage', () => {
  it('search fixture yields unique ojph ids', () => {
    const hits = parseSearchPage(fixture('search-react.html'));
    const ids = hits.map((h) => h.id);
    expect(hits.length).toBeGreaterThanOrEqual(5);
    expect(hits[0]).toEqual({
      id: 'ojph_1772864',
      url: 'https://www.onlinejobs.ph/jobseekers/job/full-stack-software-engineer-maintenance-qa-technical-operations-1772864',
      title: 'full stack software engineer maintenance qa technical operations',
    });
    expect(new Set(ids).size).toBe(ids.length);
    for (const h of hits) {
      expect(
        h.url.startsWith('https://www.onlinejobs.ph/jobseekers/job/'),
      ).toBe(true);
      expect(h.id).toMatch(/^ojph_\d{5,}$/);
    }
  });

  it('blocked page yields []', () => {
    expect(parseSearchPage(fixture('blocked.html'))).toEqual([]);
  });
});

describe('parseJobPage', () => {
  it('job page extracts fields', () => {
    const cases = [
      ['job-1.html', 'Part Time', '1250-1450', '20', 'About Lumina'],
      [
        'job-2.html',
        'Any',
        'PHP 638/Hour',
        '40',
        'We are looking for a skilled',
      ],
    ] as const;
    for (const [name, type, salary, hours, intro] of cases) {
      const job = parseJobPage(fixture(name), 'fallback');
      expect(job.title).not.toBe('');
      expect(job.title).not.toBe('fallback');
      expect([job.employmentType, job.salary, job.hoursPerWeek]).toEqual([
        type,
        salary,
        hours,
      ]);
      expect(job.description.startsWith(intro)).toBe(true);
      expect(job.description.length).toBeLessThanOrEqual(1500);
      expect(
        job.pageText.startsWith(
          `Type of work: ${type}
Salary: ${salary}
Hours per week: ${hours}

${intro}`,
        ),
      ).toBe(true);
      expect(job.pageText.length).toBeLessThanOrEqual(6000);
      expect(job.pageText).not.toContain('<script');
    }
  });

  it('falls back to given title when no h1', () => {
    expect(parseJobPage('<p>no heading</p>', 'Given Title').title).toBe(
      'Given Title',
    );
  });
});
