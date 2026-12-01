import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs build config
import { options } from '../build.options.mjs';

describe('production bundle', () => {
  it('can call the Telegram API through grammY', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'jh-bundle-'));
    const server = createServer((_req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          ok: true,
          result: {
            id: 1,
            is_bot: true,
            first_name: 'B',
            username: 'probe_bot',
          },
        }),
      );
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    try {
      const out = join(dir, 'probe.mjs');
      await build({
        ...(options as object),
        entryPoints: [join(__dirname, 'fixtures/bundleProbe.ts')],
        outfile: out,
        logLevel: 'silent',
      });
      const { port } = server.address() as { port: number };
      const { stdout } = await promisify(execFile)(process.execPath, [
        out,
        `http://127.0.0.1:${port}`,
      ]);
      expect(stdout.trim()).toBe('ok probe_bot');
    } finally {
      server.close();
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
