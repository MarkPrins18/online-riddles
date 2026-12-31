import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

export type Client = SupabaseClient<Database>;

/**
 * Calls one of the functions in supabase/migrations and types its result.
 * Those functions return jsonb, which the generated-style Database type can
 * only describe as `Json`; the caller states the shape once, right here.
 */
export async function callRpc<T>(
  supabase: Client,
  name: string,
  args: Record<string, unknown> = {}
): Promise<T> {
  const { data, error } = await (
    supabase.rpc as unknown as (
      fn: string,
      params: Record<string, unknown>
    ) => PromiseLike<{ data: unknown; error: unknown }>
  ).call(supabase, name, args);
  if (error) throw error;
  return data as T;
}

/** The SQLSTATE a function raised (see the `errcode`s in the migration), if any. */
export function rpcErrorCode(error: unknown): string | null {
  return error && typeof error === "object" && "code" in error
    ? String((error as { code: unknown }).code)
    : null;
}

export const NOT_ENOUGH_PLAYERS = "RM002";
export const NO_SUITABLE_CASES = "RM003";
