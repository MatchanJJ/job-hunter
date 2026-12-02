import { createContext } from './context';

const names = [
  'alert',
  'collect',
  'daily',
  'digest',
  'expire',
  'housekeeping',
  'score',
  'sheetSync',
  'weekly',
] as const;

function usage(): void {
  console.log(
    `Usage: pnpm --filter @jh/worker job <name>\nJobs: ${names.join(', ')}`,
  );
}

const name = process.argv[2];
if (
  !name ||
  name === '--help' ||
  !(names as readonly string[]).includes(name)
) {
  usage();
  process.exit(name && name !== '--help' ? 1 : 0);
}

const ctx = createContext();
let code = 0;
try {
  const r = await ctx.jobs[name as (typeof names)[number]]();
  console.log(r === 'locked' ? 'locked' : JSON.stringify(r));
} catch (err) {
  ctx.log.error({ err }, `job ${name} failed`);
  code = 1;
} finally {
  await ctx.db.$client.end();
}
process.exit(code);
