import pino from 'pino';

export type Logger = pino.Logger;

// TRD §5.2 paths plus top-level forms (pino's `*.x` only matches one level down).
export const REDACT_PATHS = [
  '*.apiKey',
  '*.key',
  '*.refreshToken',
  '*.accessToken',
  '*.token',
  'apiKey',
  'key',
  'refreshToken',
  'accessToken',
  'token',
  'headers.authorization',
  'headers["x-goog-api-key"]',
];

export function createLogger(
  opts: { level?: string; destination?: pino.DestinationStream } = {},
): Logger {
  return pino(
    { level: opts.level ?? 'info', redact: REDACT_PATHS },
    opts.destination,
  );
}
