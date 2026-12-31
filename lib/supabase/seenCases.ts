import type { Client } from "./rpc";

// seen_cases is only ever written by the database itself (at a reveal, or when
// a storyteller opens a solution). A browser can read and wipe its own rows.
type Untyped = { from: (table: string) => {
  select: (columns: string, options: { count: "exact"; head: true }) => PromiseLike<{ count: number | null; error: unknown }>;
  delete: () => { eq: (column: string, value: string) => PromiseLike<{ error: unknown }> };
} };

export async function countSeenCases(supabase: Client): Promise<number> {
  const { count, error } = await (supabase as unknown as Untyped).from("seen_cases").select("*", { count: "exact", head: true });
  if (error) throw error;
  return count ?? 0;
}

export async function forgetSeenCases(supabase: Client, userId: string): Promise<void> {
  const { error } = await (supabase as unknown as Untyped).from("seen_cases").delete().eq("user_id", userId);
  if (error) throw error;
}
