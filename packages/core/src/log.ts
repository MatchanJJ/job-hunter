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
  '*.headers.authorization',
  '*.headers.Authorization',
  'headers.Authorization',
  '*.headers["x-goog-api-key"]',
  'access_token',
  'refresh_token',
  '*.access_token',
  '*.refresh_token',
  'client_secret',
  '*.client_secret',
];

const safeErr = (e: unknown) => {
  const { type, message, stack, code, status } = pino.stdSerializers.err(
    e as Error,
  ) as Record<string, unknown>;
  return { type, message, stack, code, status };
};

export function createLogger(
  opts: { level?: string; destination?: pino.DestinationStream } = {},
): Logger {
  return pino(
    {
      level: opts.level ?? 'info',
      redact: REDACT_PATHS,
      // Whitelist only: library errors (axios/gaxios) carry config.headers and bodies.
      serializers: { err: safeErr },
    },
    opts.destination,
  );
}
