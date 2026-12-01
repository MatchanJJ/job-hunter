import { createLogger, formatAlert } from '@jh/core';
import {
  createLinkToken,
  jobs,
  markBlocked,
  profiles,
  telegramLinks,
  userJobs,
  users,
  type Db,
} from '@jh/db';
import { freshDb } from '@jh/db/test';
import { and, eq } from 'drizzle-orm';
import type { Bot } from 'grammy';
import { describe, expect, it } from 'vitest';
import { createBot, THROTTLE_OPTIONS } from '../src/bot/createBot';

const log = createLogger({ level: 'silent' });
const NOW = new Date('2026-06-10T00:00:00Z');
const INVITE = 'Hi! Job Hunter is invite-only.';
const EXPIRED =
  'That link expired — open Job Hunter and tap Connect Telegram again.';
const NOT_YOURS = "This job isn't on your list.";

type Call = { method: string; payload: Record<string, unknown> };

function harness(db: Db, appUrl?: string, opts: { failEdit?: boolean } = {}) {
  const bot: Bot = createBot('123:fake', { db, log, appUrl, now: () => NOW });
  bot.botInfo = {
    id: 1,
    is_bot: true,
    first_name: 'JH',
    username: 'jh_bot',
    can_join_groups: true,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
    can_connect_to_business: false,
    has_main_web_app: false,
    has_topics_enabled: false,
    allows_users_to_create_topics: false,
  } as never;
  const calls: Call[] = [];
  bot.api.config.use((_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    if (opts.failEdit && method === 'editMessageReplyMarkup')
      return Promise.resolve({
        ok: false,
        error_code: 400,
        description: 'message is not modified',
      } as never);
    return Promise.resolve({ ok: true, result: true } as never);
  });
  let id = 1;
  const text = (
    t: string,
    from = 500,
    chat: { id: number; type: string } = { id: from, type: 'private' },
  ) =>
    bot.handleUpdate({
      update_id: id++,
      message: {
        message_id: id,
        date: 1,
        chat,
        from: { id: from, is_bot: false, first_name: 'T' },
        text: t,
        ...(t.startsWith('/')
          ? {
              entities: [
                {
                  type: 'bot_command',
                  offset: 0,
                  length: t.split(' ')[0]!.length,
                },
              ],
            }
          : {}),
      },
    } as never);
  const press = (data: string, from: number) =>
    bot.handleUpdate({
      update_id: id++,
      callback_query: {
        id: `cb${id}`,
        chat_instance: 'x',
        from: { id: from, is_bot: false, first_name: 'T' },
        data,
        message: {
          message_id: 9,
          date: 1,
          chat: { id: from, type: 'private' },
        },
      },
    } as never);
  const sent = (m = 'sendMessage') =>
    calls.filter((c) => c.method === m).map((c) => c.payload);
  return { bot, calls, text, press, sent };
}

async function seedUser(db: Db, n: number, linked = true) {
  const [u] = await db
    .insert(users)
    .values({ googleSub: `g${n}`, email: `u${n}@x.test`, name: `U${n}` })
    .returning({ id: users.id });
  const id = u!.id;
  await db.insert(profiles).values({
    userId: id,
    profileText: 'p'.repeat(30),
    keywords: ['react'],
  });
  if (linked)
    await db
      .insert(telegramLinks)
      .values({ userId: id, chatId: 1000 + n, tgUserId: 1000 + n });
  return id;
}

async function seedJob(
  db: Db,
  userId: string,
  jobId = 'ojph_12345',
  status: 'alerted' | 'expired' = 'alerted',
) {
  await db
    .insert(jobs)
    .values({
      id: jobId,
      url: `https://x.test/${jobId}`,
      title: `T <${jobId}>`,
    })
    .onConflictDoNothing();
  await db.insert(userJobs).values({
    userId,
    jobId,
    status,
    score: 80,
    fit: 'strong',
    reasons: 'ok',
    scoredAt: new Date(NOW.getTime() - 3600_000),
  });
}

const statusOf = async (db: Db, userId: string, jobId = 'ojph_12345') =>
  (
    await db
      .select({ status: userJobs.status })
      .from(userJobs)
      .where(and(eq(userJobs.userId, userId), eq(userJobs.jobId, jobId)))
  )[0]!.status;

describe('bot', () => {
  it('/start valid token links and greets', async () => {
    const db = await freshDb();
    const uid = await seedUser(db, 1, false);
    const token = await createLinkToken(
      db,
      uid,
      new Date(NOW.getTime() - 1000),
    );
    const h = harness(db);
    await h.text(`/start ${token}`, 777);
    const [link] = await db
      .select()
      .from(telegramLinks)
      .where(eq(telegramLinks.userId, uid));
    expect(link).toMatchObject({ chatId: 777, tgUserId: 777 });
    expect(h.sent()[0]).toMatchObject({
      chat_id: 777,
      parse_mode: 'HTML',
      text: "Linked! I'll message you when a strong match shows up. First search: tomorrow 8 AM. Commands: /top /stats /pause /help",
    });
  });

  it('/start expired token replies with expired copy', async () => {
    const db = await freshDb();
    const uid = await seedUser(db, 1, false);
    const token = await createLinkToken(
      db,
      uid,
      new Date(NOW.getTime() - 3600_000),
    );
    const h = harness(db);
    await h.text(`/start ${token}`, 777);
    expect(h.sent()[0]!.text).toBe(EXPIRED);
    expect(await db.select().from(telegramLinks)).toHaveLength(0);
  });

  it('unlinked chat gets invite-only reply', async () => {
    const db = await freshDb();
    const h = harness(db, 'https://app.test');
    await h.text('/top');
    await h.text('hello');
    await h.text('/start');
    expect(h.sent().map((s) => s.text)).toEqual([
      'Hi! Job Hunter is invite-only. Sign up at https://app.test.',
      'Hi! Job Hunter is invite-only. Sign up at https://app.test.',
      'Hi! Job Hunter is invite-only. Sign up at https://app.test.',
    ]);
  });

  it('R46: copy without APP_URL omits the link', async () => {
    const db = await freshDb();
    const uid = await seedUser(db, 1);
    const h = harness(db);
    await h.text('/start', 5);
    await h.text('/settings', 1001);
    expect(h.sent().map((s) => s.text)).toEqual([
      INVITE,
      'The settings page is coming soon.',
    ]);
    expect(uid).toBeTruthy();
  });

  it('/start without token and /settings for a linked user', async () => {
    const db = await freshDb();
    await seedUser(db, 1);
    const h = harness(db, 'https://app.test');
    await h.text('/start', 1001);
    await h.text('/settings', 1001);
    expect(h.sent().map((s) => s.text)).toEqual([
      "You're linked. Use /help.",
      'https://app.test/settings',
    ]);
  });

  it('/pause sets alerts_paused', async () => {
    const db = await freshDb();
    const uid = await seedUser(db, 1);
    const h = harness(db);
    const paused = async () =>
      (await db.select().from(profiles).where(eq(profiles.userId, uid)))[0]!
        .alertsPaused;
    await h.text('/pause', 1001);
    expect(await paused()).toBe(true);
    await h.text('/resume', 1001);
    expect(await paused()).toBe(false);
    expect(h.sent().map((s) => s.text)).toEqual([
      'Alerts paused. Scoring continues — /resume turns them back on.',
      'Alerts resumed.',
    ]);
  });

  it('/help and other text list the commands', async () => {
    const db = await freshDb();
    await seedUser(db, 1);
    const h = harness(db);
    await h.text('/help', 1001);
    await h.text('whatever', 1001);
    const [a, b] = h.sent().map((s) => s.text as string);
    expect(a).toBe(b);
    for (const c of [
      '/top',
      '/stats',
      '/pause',
      '/resume',
      '/settings',
      '/help',
    ])
      expect(a).toContain(c);
  });

  it('/top empty', async () => {
    const db = await freshDb();
    await seedUser(db, 1);
    const h = harness(db);
    await h.text('/top', 1001);
    expect(h.sent()[0]!.text).toBe('No jobs in the last 7 days yet.');
  });

  it('/top sends each job with its keyboard', async () => {
    const db = await freshDb();
    const uid = await seedUser(db, 1);
    await seedJob(db, uid);
    const h = harness(db);
    await h.text('/top', 1001);
    const expected = formatAlert({
      id: 'ojph_12345',
      title: 'T <ojph_12345>',
      url: 'https://x.test/ojph_12345',
      score: 80,
      fit: 'strong',
      reasons: 'ok',
      redFlags: '',
    });
    expect(h.sent()).toHaveLength(1);
    expect(h.sent()[0]).toMatchObject({
      text: expected.text,
      parse_mode: 'HTML',
      reply_markup: expected.keyboard,
    });
  });

  it('/top reply disables link previews', async () => {
    const db = await freshDb();
    const uid = await seedUser(db, 1);
    await seedJob(db, uid);
    const h = harness(db);
    await h.text('/top', 1001);
    expect(h.sent()[0]!.link_preview_options).toMatchObject({
      is_disabled: true,
    });
  });

  it('/stats layout', async () => {
    const db = await freshDb();
    const uid = await seedUser(db, 1);
    await seedJob(db, uid, 'ojph_11111');
    await seedJob(db, uid, 'ojph_22222');
    await db
      .update(userJobs)
      .set({ status: 'applied' })
      .where(eq(userJobs.jobId, 'ojph_22222'));
    const h = harness(db);
    await h.text('/stats', 1001);
    expect(h.sent()[0]!.text).toBe(
      '<b>Last 7 days</b>\nScored 0 · Alerted 1 · Applied 1 · Saved 0 · Skipped 0\n<b>All time</b>\nApplied 1',
    );
  });

  it('plain /start reactivates a blocked link', async () => {
    const db = await freshDb();
    const uid = await seedUser(db, 1);
    await markBlocked(db, uid);
    const h = harness(db);
    await h.text('/start', 1001);
    const [l] = await db
      .select()
      .from(telegramLinks)
      .where(eq(telegramLinks.userId, uid));
    expect(l!.status).toBe('active');
    expect(h.sent()[0]!.text).toBe("You're linked. Use /help.");
  });

  it('throttler caps global sends at 25 per second', () => {
    expect(THROTTLE_OPTIONS.global).toMatchObject({
      reservoir: 25,
      reservoirRefreshAmount: 25,
      reservoirRefreshInterval: 1000,
    });
  });

  it('group chat ignored', async () => {
    const db = await freshDb();
    await seedUser(db, 1);
    const h = harness(db);
    await h.text('/help', 1001, { id: -50, type: 'group' });
    await h.text('/start', 5, { id: -51, type: 'supergroup' });
    expect(h.calls).toEqual([]);
  });

  it('forwarded button from another user is rejected', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1);
    const b = await seedUser(db, 2);
    await seedJob(db, a);
    const h = harness(db);
    await h.press('ap:12345', 1002); // user B's tg id
    expect(await statusOf(db, a)).toBe('alerted');
    expect(h.sent('answerCallbackQuery')).toHaveLength(1);
    expect(h.sent('answerCallbackQuery')[0]!.text).toBe(NOT_YOURS);
    expect(h.sent('editMessageReplyMarkup')).toHaveLength(0);
    expect(b).toBeTruthy();
  });

  it('unlinked presser is rejected', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1);
    await seedJob(db, a);
    const h = harness(db);
    await h.press('sv:12345', 9999);
    expect(h.sent('answerCallbackQuery')[0]!.text).toBe(NOT_YOURS);
    expect(await statusOf(db, a)).toBe('alerted');
  });

  it('late press on expired job still applies', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1);
    await seedJob(db, a, 'ojph_12345', 'expired');
    const h = harness(db);
    await h.press('ap:12345', 1001);
    expect(await statusOf(db, a)).toBe('applied');
    expect(h.sent('answerCallbackQuery')[0]!.text).toBe('Marked as applied');
    expect(h.sent('editMessageReplyMarkup')[0]!.reply_markup).toEqual({
      inline_keyboard: [[{ text: '✓ Applied', callback_data: 'noop' }]],
    });
  });

  it('repeat press is idempotent and always answers', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1);
    await seedJob(db, a);
    const h = harness(db, undefined, { failEdit: true });
    await h.press('sv:12345', 1001);
    await h.press('sv:12345', 1001);
    await h.press('noop', 1001);
    expect(await statusOf(db, a)).toBe('saved');
    expect(h.sent('answerCallbackQuery').map((s) => s.text)).toEqual([
      'Marked as saved',
      'Marked as saved',
      undefined,
    ]);
  });

  it('answers even when decideJob throws', async () => {
    const db = await freshDb();
    await seedUser(db, 1);
    const h = harness(db);
    await db.$client.query('ALTER TABLE user_jobs RENAME TO user_jobs_x');
    try {
      // handleUpdate surfaces the error (bot.catch only applies under bot.start).
      await expect(h.press('ap:12345', 1001)).rejects.toThrow();
    } finally {
      await db.$client.query('ALTER TABLE user_jobs_x RENAME TO user_jobs');
    }
    expect(h.sent('answerCallbackQuery')).toHaveLength(1);
  });
});
