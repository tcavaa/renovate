/**
 * The unique constraint a write ran into, or null when it failed of something else. Checking
 * first tells most people; two requests at the same moment both pass the check, and the
 * database refuses the second. Drizzle wraps the driver's error, which is its `cause`.
 */
export function uniqueViolation(error: unknown): string | null {
  for (let e = error as { code?: unknown; constraint?: unknown; cause?: unknown } | null | undefined; e; e = e.cause as typeof e) {
    if (e.code === '23505') return typeof e.constraint === 'string' ? e.constraint : '';
  }
  return null;
}
