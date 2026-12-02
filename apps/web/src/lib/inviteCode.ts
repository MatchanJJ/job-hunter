// Invite codes are XXXX-XXXX in Crockford base32 (no I, L, O or U), see @jh/db createInvite.
const CHARS = /[^0-9A-HJKMNP-TV-Z]/g;

/** Uppercases, maps look-alikes, drops anything else outside the code alphabet, and inserts the hyphen. */
export function formatInvite(raw: string): string {
  const s = raw
    .toUpperCase()
    .replace(/O/g, '0') // Crockford: O reads as 0, I and L as 1
    .replace(/[IL]/g, '1')
    .replace(CHARS, '')
    .slice(0, 8);
  return s.length > 4 ? `${s.slice(0, 4)}-${s.slice(4)}` : s;
}

export const isInviteCode = (s: string) =>
  /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/.test(s);
