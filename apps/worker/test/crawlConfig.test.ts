import { expect, it } from 'vitest';
import { CRAWL_LIMITS } from '../src/crawlConfig';

it('crawl limits match the spec', () => {
  expect(CRAWL_LIMITS).toEqual({
    minIntervalMs: 5000,
    timeoutMs: 30_000,
    retries: 3,
    backoffMs: 10_000,
  });
});
