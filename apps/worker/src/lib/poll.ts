import { manilaDayStart } from './notify';

const JITTER_MS = 2 * 60_000;
// Crawl only while people are awake, so alerts never land at 3 AM (Manila time).
const ACTIVE_FROM_HOUR = 7;
const ACTIVE_TO_HOUR = 23;

/** Interval ± 2 min of jitter, so runs never hit OnlineJobs.ph on a fixed beat. */
export function nextPollDelayMs(
  intervalMinutes: number,
  random: () => number = Math.random,
): number {
  return intervalMinutes * 60_000 + Math.round((random() * 2 - 1) * JITTER_MS);
}

export function inActiveHours(now: Date): boolean {
  const hour = (now.getTime() - manilaDayStart(now).getTime()) / 3_600_000;
  return hour >= ACTIVE_FROM_HOUR && hour < ACTIVE_TO_HOUR;
}
