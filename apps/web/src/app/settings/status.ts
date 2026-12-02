import type { getSettingsView } from '@jh/db';
import type { Status } from './ui';

type View = Awaited<ReturnType<typeof getSettingsView>>;
const NAME = { groq: 'Groq', gemini: 'Gemini' } as const;

/** One place decides each section's status and summary, so overview and subpages agree. */
export function sections(v: View) {
  const [k1, k2] = v.keys;
  const keyBad = v.keys.some((k) => k.status === 'invalid');
  const g = v.google;
  const t = v.telegram;
  return {
    profile: {
      status: (v.profile ? 'working' : 'unset') as Status,
      summary: v.profile
        ? `${v.profile.keywords.length} keyword${v.profile.keywords.length === 1 ? '' : 's'} · alerts from score ${v.profile.minScore}`
        : 'Not set up yet',
    },
    keys: {
      status: (!k1 ? 'unset' : keyBad ? 'attention' : 'working') as Status,
      summary: !k1
        ? 'No key yet'
        : keyBad
          ? 'A key stopped working. Replace it.'
          : `${NAME[k1.provider]} ••••${k1.last4}${k2 ? ` · backup ${NAME[k2.provider]}` : ''}`,
    },
    google: {
      status: (!g.status
        ? 'unset'
        : g.status === 'ok' && g.sheetUrl
          ? 'working'
          : 'attention') as Status,
      summary: !g.status
        ? 'Not connected'
        : g.status !== 'ok'
          ? 'Lost access to your sheet. Reconnect.'
          : g.sheetUrl
            ? 'Your sheet updates every few minutes'
            : 'Your sheet is gone. Make a new one.',
    },
    telegram: {
      status: (!t.status
        ? 'unset'
        : t.status === 'active'
          ? 'working'
          : 'attention') as Status,
      summary: !t.status
        ? 'Not linked'
        : t.status === 'blocked'
          ? "We can't reach you. Unblock the bot or re-link."
          : t.username
            ? `Linked as @${t.username}`
            : 'Linked',
    },
  };
}
