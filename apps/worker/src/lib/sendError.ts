import { markBlocked, type Db } from '@jh/db';

// Duck-typed so jobs never import grammY.
export function sendError(err: unknown): {
  code?: number;
  description?: string;
} {
  const e = err as { error_code?: unknown; description?: unknown } | null;
  return {
    ...(typeof e?.error_code === 'number' ? { code: e.error_code } : {}),
    ...(typeof e?.description === 'string'
      ? { description: e.description }
      : {}),
  };
}

/** R52: marks the link blocked on a 403 or "chat not found"; returns whether it did. */
export async function blockIfUnreachable(
  db: Db,
  userId: string,
  err: unknown,
): Promise<boolean> {
  const { code, description } = sendError(err);
  if (
    code === 403 ||
    (code === 400 && /chat not found/i.test(description ?? ''))
  ) {
    await markBlocked(db, userId);
    return true;
  }
  return false;
}
