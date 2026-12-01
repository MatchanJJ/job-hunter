'use server';

import { getDb } from '@/lib/db';
import { env } from '@/lib/env';
import { requireUser } from '@/lib/session';
import { pollTelegramLinkFor, startTelegramLinkFor } from '@/lib/telegram';

export async function startTelegramLink() {
  const { uid } = await requireUser();
  return startTelegramLinkFor(
    getDb(),
    env().TELEGRAM_BOT_USERNAME,
    uid,
    new Date(),
  );
}

export async function pollTelegramLink() {
  const { uid } = await requireUser();
  return pollTelegramLinkFor(getDb(), uid, new Date());
}
