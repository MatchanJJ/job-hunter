import { describe, expect, it } from 'vitest';
import { FetchError, createPoliteFetcher } from './politeFetcher';

function setup(
  responses: Array<Response | Error>,
  over: { timeoutMs?: number; retries?: number } = {},
) {
  let t = 1000;
  const waits: number[] = [];
  const retries: Array<[number | undefined, number, number]> = [];
  const calls: Array<{ at: number; headers: Headers }> = [];
  let i = 0;
  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    calls.push({ at: t, headers: new Headers(init?.headers) });
    const r = responses[Math.min(i++, responses.length - 1)]!;
    t += 10; // request duration
    if (r instanceof Error) throw r;
    // A fresh Response per call: cancel() on a tee'd clone would never settle.
    return new Response(await r.clone().text(), {
      status: r.status,
      headers: r.headers,
    });
  }) as unknown as typeof fetch;
  const f = createPoliteFetcher({
    minIntervalMs: 5000,
    timeoutMs: over.timeoutMs ?? 30000,
    retries: over.retries ?? 3,
    backoffMs: 10000,
    userAgent: 'jh-test/1.0',
    fetchImpl,
    sleep: async (ms) => {
      waits.push(ms);
      t += ms;
    },
    now: () => t,
    onRetry: (e, n, ms) => retries.push([e.status, n, ms]),
  });
  return { f, calls, waits, retries };
}

const ok = (body = 'ok') => new Response(body, { status: 200 });

describe('politeFetcher', () => {
  it('spaces calls by minIntervalMs', async () => {
    const { f, calls } = setup([ok()]);
    await f.get('https://x/a');
    await f.get('https://x/b');
    expect(calls[1]!.at - calls[0]!.at).toBeGreaterThanOrEqual(5000);
  });

  it('serializes and spaces concurrent calls', async () => {
    const { f, calls } = setup([ok()]);
    await Promise.all([
      f.get('https://x/a'),
      f.get('https://x/b'),
      f.get('https://x/c'),
    ]);
    expect(calls[1]!.at - calls[0]!.at).toBeGreaterThanOrEqual(5000);
    expect(calls[2]!.at - calls[1]!.at).toBeGreaterThanOrEqual(5000);
  });

  it('sends user agent, no cookie', async () => {
    const { f, calls } = setup([ok()]);
    expect(await f.get('https://x/a')).toBe('ok');
    expect(calls[0]!.headers.get('user-agent')).toBe('jh-test/1.0');
    expect(calls[0]!.headers.has('cookie')).toBe(false);
  });

  it('retries 5xx up to retries with doubling backoff, then throws', async () => {
    const { f, calls, waits, retries } = setup([
      new Response('', { status: 503 }),
    ]);
    const err = await f.get('https://x/a').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FetchError);
    expect((err as FetchError).status).toBe(503);
    expect((err as FetchError).url).toBe('https://x/a');
    expect(calls).toHaveLength(3);
    expect(waits.filter((w) => w >= 10000)).toEqual([10000, 20000]);
    expect(retries).toEqual([
      [503, 1, 10000],
      [503, 2, 20000],
    ]);
    expect(calls[1]!.at - calls[0]!.at).toBeGreaterThanOrEqual(5000);
  });

  it('retries 429 then succeeds', async () => {
    const { f, calls } = setup([new Response('', { status: 429 }), ok('fine')]);
    expect(await f.get('https://x/a')).toBe('fine');
    expect(calls).toHaveLength(2);
  });

  it('does not retry 404', async () => {
    const { f, calls } = setup([new Response('', { status: 404 })]);
    await expect(f.get('https://x/a')).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(1);
  });

  it('does not follow redirects: a 302 is one non-retryable call', async () => {
    const { f, calls } = setup([
      new Response('', { status: 302, headers: { location: 'https://x/b' } }),
    ]);
    await expect(f.get('https://x/a')).rejects.toMatchObject({ status: 302 });
    expect(calls).toHaveLength(1);
  });

  it('aborts after timeoutMs', async () => {
    const fetchImpl = ((_u: string, init?: RequestInit) =>
      new Promise((_res, rej) => {
        init?.signal?.addEventListener('abort', () =>
          rej(new Error('aborted')),
        );
      })) as unknown as typeof fetch;
    const f = createPoliteFetcher({
      minIntervalMs: 0,
      timeoutMs: 20,
      retries: 1,
      backoffMs: 0,
      userAgent: 'ua',
      fetchImpl,
      sleep: async () => {},
    });
    const err = await f.get('https://x/a').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FetchError);
    expect((err as FetchError).status).toBeUndefined();
  });
});
