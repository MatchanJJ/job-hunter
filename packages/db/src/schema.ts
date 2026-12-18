import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  char,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  pgView,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

export const userRole = pgEnum('user_role', ['user', 'admin']);
export const userStatus = pgEnum('user_status', ['active', 'disabled']);
export const googleStatus = pgEnum('google_status', [
  'ok',
  'expired',
  'revoked',
]);
export const llmProvider = pgEnum('llm_provider', ['groq', 'gemini']);
export const keyStatus = pgEnum('key_status', [
  'ok',
  'invalid',
  'rate_limited',
]);
export const tgStatus = pgEnum('tg_status', ['active', 'blocked']);
export const detailStatus = pgEnum('detail_status', [
  'pending',
  'done',
  'failed',
]);
export const userJobStatus = pgEnum('user_job_status', [
  'pending',
  'scored',
  'alerted',
  'applied',
  'saved',
  'skipped',
  'expired',
  'score_failed',
]);
export const jobFit = pgEnum('job_fit', ['strong', 'possible', 'weak']);
export const noticeKind = pgEnum('notice_kind', ['llm_key', 'google', 'sheet']);

const tstz = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => tstz('created_at').notNull().defaultNow();
const updatedAt = () =>
  tstz('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => sql`now()`);

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  googleSub: text('google_sub').notNull().unique(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  role: userRole('role').notNull().default('user'),
  status: userStatus('status').notNull().default('active'),
  onboardedAt: tstz('onboarded_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const inviteCodes = pgTable('invite_codes', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: text('code').notNull().unique(),
  createdBy: uuid('created_by').references(() => users.id, {
    onDelete: 'set null',
  }),
  usedBy: uuid('used_by')
    .unique()
    .references(() => users.id, { onDelete: 'set null' }),
  usedAt: tstz('used_at'),
  expiresAt: tstz('expires_at'),
  createdAt: createdAt(),
});

export const googleConnections = pgTable('google_connections', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  refreshTokenEnc: text('refresh_token_enc').notNull(),
  keyVersion: smallint('key_version').notNull(),
  scopes: text('scopes').notNull(),
  sheetId: text('sheet_id'),
  sheetUrl: text('sheet_url'),
  status: googleStatus('status').notNull().default('ok'),
  lastSyncAt: tstz('last_sync_at'),
  lastError: text('last_error'),
  updatedAt: updatedAt(),
});

export const llmKeys = pgTable(
  'llm_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: llmProvider('provider').notNull(),
    priority: smallint('priority').notNull(),
    keyEnc: text('key_enc').notNull(),
    keyVersion: smallint('key_version').notNull(),
    last4: char('last4', { length: 4 }).notNull(),
    model: text('model').notNull(),
    status: keyStatus('status').notNull().default('ok'),
    lastError: text('last_error'),
    lastOkAt: tstz('last_ok_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('llm_keys_priority_check', sql`${t.priority} IN (1, 2)`),
    unique('llm_keys_user_id_priority_key').on(t.userId, t.priority),
    unique('llm_keys_user_id_provider_key').on(t.userId, t.provider),
  ],
);

export const telegramLinks = pgTable('telegram_links', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  chatId: bigint('chat_id', { mode: 'number' }).notNull().unique(),
  tgUserId: bigint('tg_user_id', { mode: 'number' }).notNull().unique(),
  username: text('username'),
  status: tgStatus('status').notNull().default('active'),
  linkedAt: tstz('linked_at').notNull().defaultNow(),
});

export const linkTokens = pgTable('link_tokens', {
  token: text('token').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: tstz('expires_at').notNull(),
  usedAt: tstz('used_at'),
  createdAt: createdAt(),
});

export const profiles = pgTable(
  'profiles',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    profileText: text('profile_text').notNull(),
    keywords: text('keywords').array().notNull(),
    excludeTerms: text('exclude_terms')
      .array()
      .notNull()
      .default(sql`'{}'`),
    minScore: smallint('min_score').notNull().default(75),
    alertsPaused: boolean('alerts_paused').notNull().default(false),
    updatedAt: updatedAt(),
  },
  (t) => [
    check(
      'profiles_profile_text_check',
      sql`char_length(${t.profileText}) BETWEEN 20 AND 4000`,
    ),
    check(
      'profiles_keywords_check',
      sql`cardinality(${t.keywords}) BETWEEN 1 AND 5`,
    ),
    check(
      'profiles_exclude_terms_check',
      sql`cardinality(${t.excludeTerms}) <= 20`,
    ),
    check('profiles_min_score_check', sql`${t.minScore} BETWEEN 50 AND 95`),
  ],
);

export const jobs = pgTable(
  'jobs',
  {
    id: text('id').primaryKey(),
    url: text('url').notNull(),
    title: text('title').notNull(),
    employmentType: text('employment_type'),
    salary: text('salary'),
    hoursPerWeek: text('hours_per_week'),
    skills: text('skills'),
    description: text('description'),
    pageText: text('page_text'),
    detailStatus: detailStatus('detail_status').notNull().default('pending'),
    detailAttempts: smallint('detail_attempts').notNull().default(0),
    keywordsHit: text('keywords_hit')
      .array()
      .notNull()
      .default(sql`'{}'`),
    foundAt: tstz('found_at').notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('jobs_detail_queue')
      .on(t.detailStatus, t.foundAt)
      .where(sql`${t.detailStatus} = 'pending'`),
    index('jobs_found_at').on(t.foundAt.desc().nullsFirst()),
  ],
);

export const userJobs = pgTable(
  'user_jobs',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    jobId: text('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    status: userJobStatus('status').notNull().default('pending'),
    score: smallint('score'),
    fit: jobFit('fit'),
    reasons: text('reasons'),
    redFlags: text('red_flags'),
    model: text('model'),
    scoreAttempts: smallint('score_attempts').notNull().default(0),
    scoreFailedAt: tstz('score_failed_at'),
    sheetRow: integer('sheet_row'),
    createdAt: createdAt(),
    scoredAt: tstz('scored_at'),
    alertedAt: tstz('alerted_at'),
    decidedAt: tstz('decided_at'),
    syncedAt: tstz('synced_at'),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.jobId] }),
    check('user_jobs_score_check', sql`${t.score} BETWEEN 0 AND 100`),
    index('user_jobs_status').on(t.userId, t.status),
    index('user_jobs_scored').on(t.userId, t.scoredAt.desc().nullsFirst()),
    index('user_jobs_unsynced')
      .on(t.userId)
      .where(sql`${t.syncedAt} IS NULL`),
  ],
);

export const notices = pgTable(
  'notices',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: noticeKind('kind').notNull(),
    lastSentAt: tstz('last_sent_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind] })],
);

export const runs = pgTable(
  'runs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    stage: text('stage').notNull(),
    startedAt: tstz('started_at').notNull().defaultNow(),
    finishedAt: tstz('finished_at'),
    ok: boolean('ok'),
    stats: jsonb('stats')
      .notNull()
      .default(sql`'{}'`),
    error: text('error'),
  },
  (t) => [
    index('runs_stage_started').on(t.stage, t.startedAt.desc().nullsFirst()),
  ],
);

// SQL lives only in the hand-appended migration; .existing() keeps drizzle-kit from diffing it.
export const adminUserStatus = pgView('admin_user_status', {
  id: uuid('id').notNull(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  role: userRole('role').notNull(),
  status: userStatus('status').notNull(),
  createdAt: tstz('created_at').notNull(),
  onboardedAt: tstz('onboarded_at'),
  keyOk: boolean('key_ok').notNull(),
  telegramStatus: tgStatus('telegram_status'),
  googleStatus: googleStatus('google_status'),
  lastScoredAt: tstz('last_scored_at'),
  profileOk: boolean('profile_ok').notNull(),
  keysWorking: integer('keys_working').notNull(),
}).existing();
