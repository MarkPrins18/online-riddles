import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

type Client = SupabaseClient<Database>;

/** Coins mode: hand one of your own coins to a teammate (see give_coin in schema.sql). */
export async function giveCoin(supabase: Client, fromPlayerId: string, toPlayerId: string): Promise<void> {
  const { error } = await supabase.rpc("give_coin", {
    from_player_id: fromPlayerId,
    to_player_id: toPlayerId,
  });

  if (error) throw error;
}
