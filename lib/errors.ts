// Postgres and PostgREST error classes that describe our own mistakes or a
// broken connection. Never something a player should have to read.
const INTERNAL_CODE = /^(08|22|23|25|40|42|53|54|55|57|58|XX|PGRST)/;
const NETWORK_MESSAGE = /failed to fetch|load failed|networkerror|network request failed/i;

/**
 * The message to show for a failed action. Supabase throws plain
 * PostgrestError-shaped objects, not real `Error` instances, so this looks at
 * `.message` on anything. Messages written for players (a full room, a name
 * filter, asking too fast) come through; technical ones make way for the
 * caller's own explanation.
 */
export function getErrorMessage(error: unknown, fallback: string): string {
  if (!error || typeof error !== "object" || !("message" in error)) return fallback;
  const { message, code } = error as { message: unknown; code?: unknown };
  if (typeof message !== "string" || !message || NETWORK_MESSAGE.test(message)) return fallback;
  if (typeof code === "string" && INTERNAL_CODE.test(code)) return fallback;
  return message;
}
