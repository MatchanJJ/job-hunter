import type { z } from 'zod';

export function loadEnv<T extends z.ZodType>(
  schema: T,
  source: Record<string, string | undefined> = process.env,
): z.infer<T> {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  // Names only: zod messages can echo input values.
  const names = [
    ...new Set(result.error.issues.map((i) => String(i.path[0] ?? '(root)'))),
  ];
  throw new Error('Invalid env: ' + names.join(', '));
}
