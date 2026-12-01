import { describe, expect, it } from 'vitest';
import {
  callbackData,
  decidedKeyboard,
  escapeHtml,
  formatAlert,
  formatDigest,
  formatWeekly,
  parseCallback,
  splitMessages,
} from './format';

const job = {
  id: 'ojph_1647384',
  title: 'Web Developer (React)',
  url: 'https://www.onlinejobs.ph/jobseekers/job/...',
  score: 82,
  fit: 'strong',
  employmentType: 'Part Time',
  salary: '$600/month',
  hoursPerWeek: '20',
  reasons: 'Matches React, Next.js; asks for 2 yrs experience.',
  redFlags: 'unpaid trial',
};

describe('format', () => {
  it('alert matches design brief layout', () => {
    const { text, keyboard } = formatAlert(job);
    expect(text).toBe(
      [
        '<b>Web Developer (React)</b>',
        '⭐ 82 · strong',
        'Part Time · $600/month · 20 h/wk',
        'Matches React, Next.js; asks for 2 yrs experience.',
        '⚠️ Red flags: unpaid trial',
        '<a href="https://www.onlinejobs.ph/jobseekers/job/...">Open listing</a>',
      ].join('\n'),
    );
    expect(keyboard.inline_keyboard).toEqual([
      [
        { text: 'Applied', callback_data: 'ap:1647384' },
        { text: 'Save', callback_data: 'sv:1647384' },
        { text: 'Skip', callback_data: 'sk:1647384' },
      ],
    ]);
  });

  it('alert omits empty optional lines', () => {
    const { text } = formatAlert({
      ...job,
      employmentType: undefined,
      salary: undefined,
      hoursPerWeek: undefined,
      redFlags: '',
    });
    expect(text).not.toContain('h/wk');
    expect(text).not.toContain('Red flags');
    expect(text.split('\n')).toHaveLength(4);
    expect(formatAlert({ ...job, hoursPerWeek: 'flexible' }).text).toContain(
      'flexible',
    );
  });

  it('escapes html in title and reasons', () => {
    const { text } = formatAlert({ ...job, title: '<b>&', reasons: '<b>&' });
    expect(text).toContain('<b>&lt;b&gt;&amp;</b>');
    expect(text).toContain('\n&lt;b&gt;&amp;\n');
  });

  it('escapes quotes in href', () => {
    expect(escapeHtml('<&">')).toBe('&lt;&amp;&quot;&gt;');
    expect(formatAlert({ ...job, url: 'https://x/"y' }).text).toContain(
      'href="https://x/&quot;y"',
    );
  });

  it('callback round-trips and fits 64 bytes', () => {
    const d = callbackData('ap', 'ojph_1647384');
    expect(d).toBe('ap:1647384');
    expect(Buffer.byteLength(d)).toBeLessThanOrEqual(64);
    expect(parseCallback(d)).toEqual({
      status: 'applied',
      jobId: 'ojph_1647384',
    });
    expect(parseCallback('sv:1647384')?.status).toBe('saved');
    expect(parseCallback('sk:1647384')?.status).toBe('skipped');
    expect(() => callbackData('ap', 'x_1')).toThrow();
  });

  it('parseCallback rejects junk', () => {
    for (const s of [
      '',
      'ap:',
      'ap:12',
      'xx:1647384',
      'ap:16473a4',
      'ap:1647384 ',
      'noop',
    ])
      expect(parseCallback(s)).toBeNull();
    expect(decidedKeyboard('saved').inline_keyboard).toEqual([
      [{ text: '✓ Saved', callback_data: 'noop' }],
    ]);
  });

  it('split never exceeds limit and never breaks a line', () => {
    expect(splitMessages([])).toEqual([]);
    const lines = Array.from(
      { length: 50 },
      (_, i) => `line ${i} ${'x'.repeat(20)}`,
    );
    const out = splitMessages(lines, 100);
    expect(out.length).toBeGreaterThan(1);
    for (const m of out) expect(m.length).toBeLessThanOrEqual(100);
    expect(out.join('\n').split('\n')).toEqual(lines);
    const cut = splitMessages(['y'.repeat(500)], 100);
    expect(cut[0]).toHaveLength(100);
    expect(cut[0]?.endsWith('…')).toBe(true);
  });

  it('empty digest message', () => {
    expect(formatDigest([])).toEqual([
      'No new matches today — your next search runs at 8 AM.',
    ]);
  });

  it('digest numbering continues across messages', () => {
    const jobs = Array.from({ length: 200 }, (_, i) => ({
      title: `Job ${i}`,
      url: `https://x/${i}`,
      score: 70,
    }));
    const out = formatDigest(jobs);
    expect(out.length).toBeGreaterThan(1);
    expect(
      out[0]?.startsWith(
        '<b>Today: 200 jobs scored</b>\n1. <a href="https://x/0">Job 0</a> · 70',
      ),
    ).toBe(true);
    expect(out[1]).not.toContain('Today:');
    expect(out[1]).toMatch(/^\d{2,3}\. /);
    expect(out.at(-1)?.endsWith('Use /top for the best of the week.')).toBe(
      true,
    );
    expect(out.join('\n')).toContain(
      '200. <a href="https://x/199">Job 199</a> · 70',
    );
  });

  it('weekly without suggestions omits Try/Drop', () => {
    const stats = {
      found: 63,
      strong: 9,
      applied: 4,
      saved: 3,
      skipped: 11,
      keywords: [{ keyword: 'react', jobs: 21, strong: 5, avgScore: 61 }],
    };
    const t = formatWeekly(stats, null);
    expect(t).toBe(
      '<b>Your week</b>\nFound 63 · Strong 9 · Applied 4 · Saved 3 · Skipped 11\n<b>Keywords</b>\nreact — 21 jobs, 5 strong, avg 61',
    );
    const s = formatWeekly(stats, {
      add: ['next.js', 'automation'],
      drop: ['intern'],
      why: 'one line',
    });
    expect(s).toContain(
      '<b>Try</b> + "next.js", + "automation" · <b>Drop</b> − "intern"\n(why: one line)',
    );
    expect(
      formatWeekly(stats, { add: [], drop: ['a'], why: 'w' }),
    ).not.toContain('Try');
  });
});
