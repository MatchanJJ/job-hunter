import { getActiveRole, type Db, type Role } from '@jh/db';
import { jwtVerify, SignJWT } from 'jose';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { NextResponse } from 'next/server';
import { assertAdmin } from './admin';
import { getDb } from './db';
import { env } from './env';

export type Session = { uid: string; role: Role };

export const SESSION_COOKIE = 'jh_session';
const MAX_AGE = 30 * 86_400;
const key = (secret: string) => new TextEncoder().encode(secret);

export async function signSession(
  s: Session,
  secret: string,
  now = new Date(),
): Promise<string> {
  const iat = Math.floor(now.getTime() / 1000);
  return new SignJWT({ uid: s.uid, role: s.role })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt(iat)
    .setExpirationTime(iat + MAX_AGE)
    .sign(key(secret));
}

export async function verifySession(
  token: string | undefined,
  secret: string,
  now = new Date(),
): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(secret), {
      algorithms: ['HS256'],
      currentDate: now,
    });
    const { uid, role } = payload;
    if (typeof uid !== 'string' || (role !== 'user' && role !== 'admin'))
      return null;
    return { uid, role };
  } catch {
    return null;
  }
}

export async function createSession(
  res: NextResponse,
  s: Session,
): Promise<void> {
  res.cookies.set(SESSION_COOKIE, await signSession(s, env().SESSION_SECRET), {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: MAX_AGE,
  });
}

export async function readSession(): Promise<Session | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return verifySession(token, env().SESSION_SECRET);
}

/** A session whose user was deleted or disabled counts as signed out. */
export async function activeSession(
  db: Db,
  s: Session | null,
): Promise<Session | null> {
  return s && (await getActiveRole(db, s.uid)) ? s : null;
}

export async function requireUser(): Promise<Session> {
  const session = await readSession(); // cookies() first: keeps pages dynamic at build
  const s = await activeSession(getDb(), session);
  if (!s) redirect('/');
  return s;
}

/** Role comes from the DB, not the cookie, so a demotion applies at once. */
export async function requireAdmin(): Promise<Session> {
  const s = await readSession();
  return assertAdmin(getDb(), s?.uid);
}
