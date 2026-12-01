import {
  COLLECT_KEYWORD_CAP,
  FetchError,
  planKeywords,
  parseJobPage,
  parseSearchPage,
} from '@jh/core';
import type { Logger, SearchHit } from '@jh/core';
import {
  countCollectRuns,
  countPendingDetails,
  listActiveKeywordInputs,
  nextDetailBatch,
  recordDetailFailure,
  saveJobDetail,
  upsertSearchHits,
  type Db,
} from '@jh/db';
import type { Notifier } from '../lib/notify';

export type CollectStats = {
  keywords: number;
  searchPages: number;
  jobsFound: number;
  newJobs: number;
  detailsFetched: number;
  detailsPending: number;
};

const blockStatus = (err: unknown) =>
  err instanceof FetchError && (err.status === 403 || err.status === 429)
    ? err.status
    : undefined;

export async function runCollect(deps: {
  db: Db;
  fetcher: { get(url: string): Promise<string> };
  notifier: Notifier;
  log: Logger;
  keywordCap?: number;
  detailCap?: number;
  /** Optional sink so partial stats survive a throw. */
  stats?: Record<string, number>;
}): Promise<CollectStats> {
  const { db, fetcher, notifier, log } = deps;
  const inputs = await listActiveKeywordInputs(db);
  const runIndex = await countCollectRuns(db);
  const keywords = planKeywords(
    inputs,
    deps.keywordCap ?? COLLECT_KEYWORD_CAP,
    runIndex,
  );
  const stats = Object.assign(deps.stats ?? {}, {
    keywords: keywords.length,
    searchPages: 0,
    jobsFound: 0,
    newJobs: 0,
    detailsFetched: 0,
    detailsPending: 0,
  }) as CollectStats;
  log.info({ keywords: keywords.length }, 'collect start');

  let blocked: number | undefined;
  const found: { keyword: string; hits: SearchHit[] }[] = [];
  for (const keyword of keywords) {
    try {
      const html = await fetcher.get(
        'https://www.onlinejobs.ph/jobseekers/jobsearch?jobkeyword=' +
          encodeURIComponent(keyword),
      );
      const hits = parseSearchPage(html);
      stats.searchPages++;
      stats.jobsFound += hits.length;
      found.push({ keyword, hits });
    } catch (err) {
      blocked = blockStatus(err);
      if (blocked) break;
      log.warn({ err, keyword }, 'search fetch failed, skipping keyword');
    }
  }

  if (!blocked && stats.jobsFound === 0 && keywords.length > 0) {
    // Nothing is written and no detail pages are fetched: hammering a blocking site makes it worse.
    await notifier.notifyAdmins(
      `🚨 Collect found 0 jobs across ${keywords.length} keywords — possible block or layout change.`,
    );
    log.warn(stats, 'collect found no jobs');
    return stats;
  }

  for (const { keyword, hits } of found)
    stats.newJobs += (await upsertSearchHits(db, hits, keyword)).inserted;

  for (const job of blocked
    ? []
    : await nextDetailBatch(db, deps.detailCap ?? 150)) {
    try {
      const html = await fetcher.get(job.url);
      await saveJobDetail(db, job.id, parseJobPage(html, job.title));
      stats.detailsFetched++;
    } catch (err) {
      blocked = blockStatus(err);
      if (blocked) break; // the job itself is fine; don't burn one of its attempts
      await recordDetailFailure(db, job.id);
      log.warn({ err, jobId: job.id }, 'detail fetch failed');
    }
  }
  if (blocked) {
    log.warn(
      { ...stats, status: blocked },
      'site pushed back, collect stopped',
    );
    throw new Error(
      `OnlineJobs.ph returned ${blocked} — collect stopped early`,
    );
  }
  stats.detailsPending = await countPendingDetails(db);
  log.info(stats, 'collect done');
  return stats;
}
