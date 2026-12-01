import { createInvite, getActiveRole, type Db } from '@jh/db';
import { notFound } from 'next/navigation';
import { z } from 'zod';

/** 404 for anyone but an active admin; role is re-read from the DB. */
export async function assertAdmin(
  db: Db,
  uid: string | undefined,
): Promise<{ uid: string; role: 'admin' }> {
  if (!uid || (await getActiveRole(db, uid)) !== 'admin') notFound();
  return { uid, role: 'admin' };
}

const Days = z.number().int().min(1).max(365).nullable();

export async function createInviteFor(
  db: Db,
  uid: string | undefined,
  rawDays: unknown,
): Promise<string> {
  const { uid: admin } = await assertAdmin(db, uid);
  const days = Days.parse(rawDays);
  const expiresAt = days === null ? null : new Date(Date.now() + days * 864e5);
  return createInvite(db, admin, expiresAt);
}
