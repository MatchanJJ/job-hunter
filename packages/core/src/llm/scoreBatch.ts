import { LlmError, kindForStatus, type Provider } from './errors';
import { ScoreResponse } from './schema';

export const LLM_TIMEOUT_MS = 60_000;

function request(
  provider: Provider,
  key: string,
  model: string,
  prompt: string,
): {
  url: string;
  headers: Record<string, string>;
  body: unknown;
} {
  if (provider === 'groq') {
    const gptOss = model.startsWith('openai/gpt-oss');
    return {
      url: 'https://api.groq.com/openai/v1/chat/completions',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: {
        model,
        messages: [{ role: 'user', content: prompt }],
        response_format: { type: 'json_object' },
        temperature: 0.2,
        ...(gptOss
          ? { reasoning_effort: 'low', max_completion_tokens: 4096 }
          : { max_tokens: 4096 }),
      },
    };
  }
  return {
    url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.2,
        maxOutputTokens: 4096,
      },
    },
  };
}

function extractText(provider: Provider, data: unknown): unknown {
  const d = data as {
    choices?: { message?: { content?: unknown } }[];
    candidates?: { content?: { parts?: { text?: unknown }[] } }[];
  } | null;
  return provider === 'groq'
    ? d?.choices?.[0]?.message?.content
    : d?.candidates?.[0]?.content?.parts?.[0]?.text;
}

/** One JSON-mode request; returns the parsed JSON object the model produced. */
export async function callLlmJson(
  provider: Provider,
  apiKey: string,
  model: string,
  prompt: string,
  fetchImpl: typeof fetch = fetch,
): Promise<unknown> {
  const req = request(provider, apiKey, model, prompt);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), LLM_TIMEOUT_MS);
  let status: number;
  let text: string;
  let retryAfter: string | null;
  try {
    const r = await fetchImpl(req.url, {
      method: 'POST',
      headers: req.headers,
      body: JSON.stringify(req.body),
      signal: ctl.signal,
    });
    status = r.status;
    retryAfter = r.headers.get('retry-after');
    text = await r.text();
  } catch {
    throw new LlmError('network', `${provider} request failed`);
  } finally {
    clearTimeout(timer);
  }
  const kind = kindForStatus(status, text);
  if (kind) {
    const secs = status === 429 && retryAfter ? Number(retryAfter) : NaN;
    throw new LlmError(kind, `${provider} returned HTTP ${status}`, {
      status,
      retryAfterMs:
        secs >= 0 && secs <= 60 ? Math.round(secs * 1000) : undefined,
    });
  }
  try {
    const content = extractText(provider, JSON.parse(text));
    if (typeof content !== 'string') throw new Error('no content');
    return JSON.parse(content);
  } catch {
    throw new LlmError('bad_output', `${provider} returned unusable output`);
  }
}

export async function scoreBatch(
  provider: Provider,
  apiKey: string,
  model: string,
  prompt: string,
  fetchImpl: typeof fetch = fetch,
): Promise<unknown[]> {
  const json = await callLlmJson(provider, apiKey, model, prompt, fetchImpl);
  try {
    return ScoreResponse.parse(json).results;
  } catch {
    throw new LlmError('bad_output', `${provider} returned unusable output`);
  }
}
