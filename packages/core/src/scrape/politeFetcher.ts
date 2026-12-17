export class FetchError extends Error {
  constructor(
    public readonly url: string,
    public readonly status?: number,
    cause?: unknown,
  ) {
    super(
      `fetch failed: ${url} (${status === undefined ? 'network/timeout' : `status ${status}`})`,
      { cause },
    );
    this.name = 'FetchError';
  }
}

export interface PoliteFetcherOptions {
  minIntervalMs: number;
  timeoutMs: number;
  /** total attempts */
  retries: number;
  /** first retry wait; doubles on each further retry */
  backoffMs: number;
  userAgent: string;
  /** called before each retry wait, e.g. to log the 429/5xx */
  onRetry?: (err: FetchError, attempt: number, waitMs: number) => void;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export function createPoliteFetcher(opts: PoliteFetcherOptions): {
  get(url: string): Promise<string>;
} {
  const doFetch = opts.fetchImpl ?? fetch;
  const sleep =
    opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  let lastEnd: number | undefined;
  let chain: Promise<unknown> = Promise.resolve();

  async function attempt(url: string): Promise<string> {
    if (lastEnd !== undefined) {
      const wait = lastEnd + opts.minIntervalMs - now();
      if (wait > 0) await sleep(wait);
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs);
    try {
      const res = await doFetch(url, {
        headers: { 'User-Agent': opts.userAgent },
        signal: ctrl.signal,
        redirect: 'manual',
        credentials: 'omit',
      });
      if (res.ok) return await res.text();
      await res.body?.cancel().catch(() => undefined);
      throw new FetchError(url, res.status);
    } catch (e) {
      throw e instanceof FetchError ? e : new FetchError(url, undefined, e);
    } finally {
      clearTimeout(timer);
      lastEnd = now();
    }
  }

  async function run(url: string): Promise<string> {
    for (let n = 1; ; n++) {
      try {
        return await attempt(url);
      } catch (e) {
        const err = e as FetchError;
        const retryable =
          err.status === undefined || err.status >= 500 || err.status === 429;
        if (!retryable || n >= opts.retries) throw err;
        const wait = opts.backoffMs * 2 ** (n - 1);
        opts.onRetry?.(err, n, wait);
        await sleep(wait);
      }
    }
  }

  return {
    get(url) {
      const p = chain.then(() => run(url));
      chain = p.catch(() => undefined);
      return p;
    },
  };
}
