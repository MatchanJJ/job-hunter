export type Provider = 'groq' | 'gemini';

export class LlmError extends Error {
  readonly retryAfterMs?: number;
  readonly status?: number;
  constructor(
    readonly kind: 'invalid' | 'rate_limited' | 'bad_output' | 'network',
    message: string,
    extra: { retryAfterMs?: number; status?: number } = {},
  ) {
    super(message);
    this.retryAfterMs = extra.retryAfterMs;
    this.status = extra.status;
    this.name = 'LlmError';
  }
}

/** Maps an HTTP status to an error kind; null means success. Body is only sniffed, never echoed. */
export function kindForStatus(
  status: number,
  body: string,
): 'invalid' | 'rate_limited' | 'bad_output' | 'network' | null {
  if (status >= 200 && status < 300) return null;
  if (status === 401 || status === 403) return 'invalid';
  if (status === 400 && body.includes('API_KEY_INVALID')) return 'invalid';
  if (status === 429) return 'rate_limited';
  if (status === 413) return 'bad_output'; // request too large for this key, not a quota signal
  return 'network';
}
