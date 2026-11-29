import { kindForStatus, type Provider } from './errors';

export async function testLlmKey(
  provider: Provider,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<
  { ok: true } | { ok: false; reason: 'invalid' | 'rate_limited' | 'network' }
> {
  const [url, headers] =
    provider === 'groq'
      ? [
          'https://api.groq.com/openai/v1/models',
          { Authorization: `Bearer ${apiKey}` },
        ]
      : [
          'https://generativelanguage.googleapis.com/v1beta/models',
          { 'x-goog-api-key': apiKey },
        ];
  try {
    const r = await fetchImpl(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(30_000),
    });
    const kind = kindForStatus(r.status, await r.text());
    if (!kind) return { ok: true };
    return { ok: false, reason: kind === 'bad_output' ? 'network' : kind };
  } catch {
    return { ok: false, reason: 'network' };
  }
}
