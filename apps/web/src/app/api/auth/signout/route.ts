import { NextResponse } from 'next/server';
import { env } from '@/lib/env';
import { SESSION_COOKIE } from '@/lib/session';

export function POST() {
  const res = NextResponse.redirect(`${env().APP_URL}/`, 303);
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
