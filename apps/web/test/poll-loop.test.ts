import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startPollLoop } from '../src/lib/poll-loop';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const idle = { linked: false, expired: false };

describe('startPollLoop', () => {
  it('never overlaps a slow poll', async () => {
    let active = 0;
    let max = 0;
    const poll = vi.fn(async () => {
      max = Math.max(max, ++active);
      await new Promise((r) => setTimeout(r, 10_000));
      active--;
      return idle;
    });
    const stop = startPollLoop({
      poll,
      intervalMs: 3000,
      maxMs: 1e9,
      onDone: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(40_000);
    stop();
    expect(max).toBe(1);
    expect(poll.mock.calls.length).toBeGreaterThan(1);
  });

  it('stops on linked and on expired', async () => {
    for (const [r, why] of [
      [{ linked: true, expired: false }, 'linked'],
      [{ linked: false, expired: true }, 'expired'],
    ] as const) {
      const poll = vi.fn(async () => r);
      const onDone = vi.fn();
      startPollLoop({ poll, intervalMs: 3000, maxMs: 1e9, onDone });
      await vi.advanceTimersByTimeAsync(20_000);
      expect(poll).toHaveBeenCalledTimes(1);
      expect(onDone).toHaveBeenCalledWith(why, r);
    }
  });

  it('times out at maxMs', async () => {
    const onDone = vi.fn();
    startPollLoop({
      poll: async () => idle,
      intervalMs: 3000,
      maxMs: 30 * 60_000,
      onDone,
    });
    await vi.advanceTimersByTimeAsync(31 * 60_000);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith('timeout', undefined);
  });

  it('stop() cancels, including an in-flight poll result', async () => {
    const onDone = vi.fn();
    const poll = vi.fn(async () => ({ linked: true, expired: false }));
    const stop = startPollLoop({ poll, intervalMs: 3000, maxMs: 1e9, onDone });
    await vi.advanceTimersByTimeAsync(3000);
    stop();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(poll).toHaveBeenCalledTimes(1);
    const stop2 = startPollLoop({ poll, intervalMs: 3000, maxMs: 1e9, onDone });
    stop2();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(poll).toHaveBeenCalledTimes(1);
  });
});
