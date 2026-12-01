import { describe, expect, it } from 'vitest';
import { SHEET_HEADERS, toSheetRow } from '..';

const job = {
  id: 'ojph_1',
  url: 'https://x.test/1',
  title: 'React dev',
  salary: '$500',
  employmentType: 'Full-time',
  hoursPerWeek: '40',
  foundAt: new Date('2026-12-01T16:05:00Z'),
};
const uj = {
  score: 82,
  fit: 'strong' as const,
  status: 'applied' as const,
  reasons: 'Good match',
  redFlags: null,
  updatedAt: new Date('2026-12-02T00:30:00Z'),
};

describe('toSheetRow', () => {
  it('row order matches headers', () => {
    const row = toSheetRow(job, uj);
    expect(row).toHaveLength(SHEET_HEADERS.length);
    expect(row).toEqual([
      'ojph_1',
      'React dev',
      '82',
      'strong',
      'applied',
      '$500',
      'Full-time',
      '40',
      'Good match',
      '',
      '=HYPERLINK("https://x.test/1","Open")',
      '2026-12-02 00:05',
      '2026-12-02 08:30',
    ]);
  });

  it('hyperlink formula escapes quotes', () => {
    const row = toSheetRow({ ...job, url: 'https://x.test/a"b' }, uj);
    expect(row[SHEET_HEADERS.indexOf('Link')]).toBe(
      '=HYPERLINK("https://x.test/a""b","Open")',
    );
  });

  it('untrusted text starting with = + - @ is not a formula', () => {
    const row = toSheetRow(
      {
        ...job,
        title: '=IMPORTXML("http://evil")',
        salary: '-5',
        employmentType: '@x',
      },
      { ...uj, reasons: '+1', redFlags: '=1+1', score: null, fit: null },
    );
    expect(row.slice(0, 10)).toEqual([
      'ojph_1',
      `'=IMPORTXML("http://evil")`,
      '',
      '',
      'applied',
      `'-5`,
      `'@x`,
      '40',
      `'+1`,
      `'=1+1`,
    ]);
  });
});
