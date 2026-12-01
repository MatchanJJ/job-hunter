import { afterEach, describe, expect, it, vi } from 'vitest';
import { register } from '../src/instrumentation';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('register', () => {
  it('exits the node server on missing env, naming the var only', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('SESSION_SECRET', 'short-secret-value');
    const exit = vi
      .spyOn(process, 'exit')
      .mockImplementation(() => undefined as never);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await register();
    expect(exit).toHaveBeenCalledWith(1);
    const msg = String(log.mock.calls[0]?.[0]);
    expect(msg).toMatch(/Invalid env: .*SESSION_SECRET/);
    expect(msg).not.toContain('short-secret-value');
  });

  it('skips the edge runtime', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'edge');
    const exit = vi
      .spyOn(process, 'exit')
      .mockImplementation(() => undefined as never);
    await register();
    expect(exit).not.toHaveBeenCalled();
  });
});
