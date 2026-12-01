import { randomInt } from 'node:crypto';
import { and, eq, gt, isNull, or } from 'drizzle-orm';
import type { Db, Tx } from '../client';
import { inviteCodes } from '../schema';

// Crockford base32: no I, L, O or U.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const part = () =>
  Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(
    '',
  );

/** createdBy is null for the bootstrap invite made before any admin exists. */
export async function createInvite(
  db: Db,
  createdBy: string | null,
  expiresAt: Date | null,
): Promise<string> {
  const code = `${part()}-${part()}`;
  await db.insert(inviteCodes).values({ code, createdBy, expiresAt });
  return code;
}

/** Claims the code for userId if it is unused and unexpired; true when claimed. */
export async function redeemInvite(
  tx: Db | Tx,
  code: string,
  userId: string,
  now: Date,
): Promise<boolean> {
  const r = await tx
    .update(inviteCodes)
    .set({ usedBy: userId, usedAt: now })
    .where(
      and(
        eq(inviteCodes.code, code.trim().toUpperCase()),
        isNull(inviteCodes.usedAt),
        or(isNull(inviteCodes.expiresAt), gt(inviteCodes.expiresAt, now)),
      ),
    )
    .returning({ id: inviteCodes.id });
  return r.length > 0;
}
