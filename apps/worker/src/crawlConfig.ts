// Binding limits for OnlineJobs.ph: >= 5 s between requests process-wide, 30 s timeout, 3 tries, backoff 10 s then 20 s.
export const CRAWL_LIMITS = {
  minIntervalMs: 5000,
  timeoutMs: 30_000,
  retries: 3,
  backoffMs: 10_000,
} as const;
