type Poll = { linked: boolean; expired: boolean; username?: string | null };

/** Chained-timeout poll: never overlaps, stops on linked/expired/maxMs or stop(). */
export function startPollLoop(o: {
  poll: () => Promise<Poll>;
  intervalMs: number;
  maxMs: number;
  onDone: (why: 'linked' | 'expired' | 'timeout', r?: Poll) => void;
}): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const started = Date.now();
  const finish = (why: 'linked' | 'expired' | 'timeout', r?: Poll) => {
    stopped = true;
    o.onDone(why, r);
  };
  const tick = async () => {
    if (stopped) return;
    if (Date.now() - started >= o.maxMs) return finish('timeout');
    try {
      const r = await o.poll();
      if (stopped) return;
      if (r.linked) return finish('linked', r);
      if (r.expired) return finish('expired', r);
    } catch {
      // transient failure: keep polling
    }
    if (!stopped) timer = setTimeout(() => void tick(), o.intervalMs);
  };
  timer = setTimeout(() => void tick(), o.intervalMs);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
