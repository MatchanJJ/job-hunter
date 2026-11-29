export type Provider = 'groq' | 'gemini';

export class LlmError extends Error {
  constructor(
    readonly kind: 'invalid' | 'rate_limited' | 'bad_output' | 'network',
    message: string,
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

/** Maps an HTTP status to an error kind; null means success. Body is only sniffed, never echoed. */
export function kindForStatus(
  status: number,
  body: string,
): 'invalid' | 'rate_limited' | 'network' | null {
  if (status >= 200 && status < 300) return null;
  if (status === 401 || status === 403) return 'invalid';
  if (status === 400 && body.includes('API_KEY_INVALID')) return 'invalid';
  if (status === 429 || status === 413) return 'rate_limited';
  return 'network';
}
