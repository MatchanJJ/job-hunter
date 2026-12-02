import { describe, expect, it } from 'vitest';
import { mapN8nRow } from './n8nCsv';

const base = {
  job_id: 'ojph_1',
  keyword: 'react',
  title: 'Dev',
  url: 'https://x.test/j/1',
  found_at: '2026-10-01T08:00:00.000+08:00',
  employment_type: 'Full Time',
  salary: '$5',
  hours_per_week: '40',
  skills: 'js',
  description: 'does things',
  score: '',
  fit: '',
  reasons: '',
  red_flags: '',
  status: 'new',
  alerted_at: '',
  applied_at: '',
  updated_at: '2026-10-02T08:00:00.000+08:00',
};

describe('mapN8nRow', () => {
  it('trims url/title and lowercases status and fit', () => {
    const m = mapN8nRow({
      ...base,
      url: ' u ',
      title: ' T ',
      status: ' Applied ',
      score: '70',
      fit: ' Strong ',
    })!;
    expect(m.job).toMatchObject({ url: 'u', title: 'T' });
    expect(m.userJob).toMatchObject({ status: 'applied', fit: 'strong' });
  });

  it.each(['new', 'enriched'])('%s rows create job only', (status) => {
    const m = mapN8nRow({ ...base, status })!;
    expect(m.userJob).toBeNull();
    expect(m.job).toMatchObject({
      id: 'ojph_1',
      detailStatus: 'done',
      keywordsHit: ['react'],
      foundAt: new Date('2026-10-01T00:00:00Z'),
    });
  });

  it('applied maps decided_at from applied_at, else updated_at', () => {
    const r = {
      ...base,
      status: 'applied',
      score: '82',
      fit: 'strong',
      reasons: 'ok',
      red_flags: 'none',
      alerted_at: '2026-10-01T09:00:00.000+08:00',
    };
    const a = mapN8nRow({ ...r, applied_at: '2026-10-03T00:00:00Z' })!;
    expect(a.userJob).toMatchObject({
      jobId: 'ojph_1',
      status: 'applied',
      score: 82,
      fit: 'strong',
      scoredAt: new Date('2026-10-02T00:00:00Z'),
      alertedAt: new Date('2026-10-01T01:00:00Z'),
      decidedAt: new Date('2026-10-03T00:00:00Z'),
    });
    expect(mapN8nRow(r)!.userJob!.decidedAt).toEqual(
      new Date('2026-10-02T00:00:00Z'),
    );
    const s = mapN8nRow({ ...r, status: 'saved', applied_at: 'ignored' })!;
    expect(s.userJob!.decidedAt).toEqual(new Date('2026-10-02T00:00:00Z'));
  });

  it('scored, alerted and expired keep their status without decided_at', () => {
    for (const status of ['scored', 'alerted', 'expired'] as const) {
      const m = mapN8nRow({ ...base, status, score: '60' })!;
      expect(m.userJob).toMatchObject({ status, decidedAt: null, score: 60 });
    }
    expect(
      mapN8nRow({ ...base, status: 'scored' })!.userJob!.scoredAt,
    ).toBeNull();
  });

  it('missing description -> detail failed', () => {
    expect(mapN8nRow({ ...base, description: '  ' })!.job.detailStatus).toBe(
      'failed',
    );
  });

  it('returns null for a missing job_id or an unparseable found_at', () => {
    expect(mapN8nRow({ ...base, job_id: '' })).toBeNull();
    expect(mapN8nRow({ ...base, found_at: 'nope' })).toBeNull();
  });
});
