export type InlineKeyboard = {
  inline_keyboard: { text: string; callback_data: string }[][];
};
export type Decision = 'applied' | 'saved' | 'skipped';

export type AlertJob = {
  id: string;
  title: string;
  url: string;
  score: number;
  fit: string;
  employmentType?: string;
  salary?: string;
  hoursPerWeek?: string;
  reasons: string;
  redFlags: string;
};
export type DigestJob = { title: string; url: string; score: number };
export type WeeklyStats = {
  found: number;
  strong: number;
  applied: number;
  saved: number;
  skipped: number;
  keywords: {
    keyword: string;
    jobs: number;
    strong: number;
    avgScore: number;
  }[];
};
export type WeeklySuggestions = { add: string[]; drop: string[]; why: string };

export const escapeHtml = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function callbackData(
  action: 'ap' | 'sv' | 'sk',
  jobId: string,
): string {
  const m = /^ojph_(\d+)$/.exec(jobId);
  if (!m) throw new Error(`Invalid job id: ${jobId}`);
  return `${action}:${m[1]}`;
}

const ACTIONS = { ap: 'applied', sv: 'saved', sk: 'skipped' } as const;

export function parseCallback(
  data: string,
): { status: Decision; jobId: string } | null {
  const m = /^(ap|sv|sk):(\d{5,})$/.exec(data);
  if (!m) return null;
  return {
    status: ACTIONS[m[1] as keyof typeof ACTIONS],
    jobId: `ojph_${m[2]}`,
  };
}

export function decidedKeyboard(status: Decision): InlineKeyboard {
  const label = {
    applied: '✓ Applied',
    saved: '✓ Saved',
    skipped: '✓ Skipped',
  }[status];
  return { inline_keyboard: [[{ text: label, callback_data: 'noop' }]] };
}

export function formatAlert(j: AlertJob): {
  text: string;
  keyboard: InlineKeyboard;
} {
  const hours =
    j.hoursPerWeek &&
    (/^\d+(\.\d+)?$/.test(j.hoursPerWeek)
      ? `${j.hoursPerWeek} h/wk`
      : j.hoursPerWeek);
  const meta = [j.employmentType, j.salary, hours]
    .filter(Boolean)
    .map((p) => escapeHtml(p as string));
  const lines = [
    `<b>${escapeHtml(j.title)}</b>`,
    `⭐ ${j.score} · ${escapeHtml(j.fit)}`,
    ...(meta.length ? [meta.join(' · ')] : []),
    escapeHtml(j.reasons),
    ...(j.redFlags ? [`⚠️ Red flags: ${escapeHtml(j.redFlags)}`] : []),
    `<a href="${escapeHtml(j.url)}">Open listing</a>`,
  ];
  const cb = (a: 'ap' | 'sv' | 'sk') => callbackData(a, j.id);
  return {
    text: lines.join('\n'),
    keyboard: {
      inline_keyboard: [
        [
          { text: 'Applied', callback_data: cb('ap') },
          { text: 'Save', callback_data: cb('sv') },
          { text: 'Skip', callback_data: cb('sk') },
        ],
      ],
    },
  };
}

export function splitMessages(lines: string[], limit = 3800): string[] {
  const out: string[] = [];
  let cur: string | null = null;
  for (const raw of lines) {
    const line = raw.length > limit ? `${raw.slice(0, limit - 1)}…` : raw;
    if (cur !== null && cur.length + 1 + line.length <= limit)
      cur += `\n${line}`;
    else {
      if (cur !== null) out.push(cur);
      cur = line;
    }
  }
  if (cur !== null) out.push(cur);
  return out;
}

export function formatDigest(jobs: DigestJob[]): string[] {
  if (jobs.length === 0)
    return ['No new matches today — your next search runs at 8 AM.'];
  return splitMessages([
    `<b>Today: ${jobs.length} jobs scored</b>`,
    ...jobs.map(
      (j, i) =>
        `${i + 1}. <a href="${escapeHtml(j.url)}">${escapeHtml(j.title)}</a> · ${j.score}`,
    ),
    'Use /top for the best of the week.',
  ]);
}

export function formatWeekly(
  s: WeeklyStats,
  sug: WeeklySuggestions | null,
): string {
  const q = (list: string[], sign: string) =>
    list.map((k) => `${sign} "${escapeHtml(k)}"`).join(', ');
  const tryDrop = sug
    ? [
        ...(sug.add.length ? [`<b>Try</b> ${q(sug.add, '+')}`] : []),
        ...(sug.drop.length ? [`<b>Drop</b> ${q(sug.drop, '−')}`] : []),
      ].join(' · ')
    : '';
  return [
    '<b>Your week</b>',
    `Found ${s.found} · Strong ${s.strong} · Applied ${s.applied} · Saved ${s.saved} · Skipped ${s.skipped}`,
    '<b>Keywords</b>',
    ...s.keywords.map(
      (k) =>
        `${escapeHtml(k.keyword)} — ${k.jobs} jobs, ${k.strong} strong, avg ${k.avgScore}`,
    ),
    ...(tryDrop ? [tryDrop] : []),
    ...(sug ? [`(why: ${escapeHtml(sug.why)})`] : []),
  ].join('\n');
}
