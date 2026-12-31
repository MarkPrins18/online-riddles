import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { forgetEverythingLocal } from "@/lib/session";
import { callRpc } from "./rpc";

type Client = SupabaseClient<Database>;

export type AccountStatus = {
  id: string;
  email: string | null;
  isAnonymous: boolean;
};

/**
 * Server-verified read of who the caller currently is (getUser, not
 * getSession, since only getUser re-checks the token against Supabase
 * instead of trusting whatever is cached locally). Returns null if there's
 * no session yet at all — callers that need one should ensureAnonymousSession
 * first.
 */
export async function getAccountStatus(supabase: Client): Promise<AccountStatus | null> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  if (!data.user.is_anonymous) await finishPendingHandover(supabase);
  return {
    id: data.user.id,
    email: data.user.email ?? null,
    isAnonymous: data.user.is_anonymous ?? true,
  };
}

/**
 * Step 1 of the passwordless flow: emails a code. The same step for a new
 * account and for signing in on another device; Supabase sorts out which.
 */
export async function requestEmailCode(supabase: Client, email: string): Promise<void> {
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true },
  });
  if (error) throw error;
}

const HANDOVER_KEY = "ors-handover";

/**
 * Step 2: verifies the code. Supabase then swaps the anonymous session for
 * the account's own user, and does not move anything along: seats in a room,
 * remembered cases, private cases and votes would stay with a user nobody can
 * reach anymore. So while still anonymous we get a one-time ticket, and hand
 * it in once signed in (start_handover / finish_handover in the database).
 */
export async function verifyEmailCode(
  supabase: Client,
  email: string,
  token: string
): Promise<void> {
  const ticket = await callRpc<string | null>(supabase, "start_handover").catch(() => null);
  const { error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error) throw error;
  if (ticket) {
    window.localStorage.setItem(HANDOVER_KEY, ticket);
    await finishPendingHandover(supabase);
  }
}

/**
 * Also called when the app starts: if the connection dropped right after
 * signing in, the ticket (valid for a day) is still here to hand in.
 */
export async function finishPendingHandover(supabase: Client): Promise<void> {
  if (typeof window === "undefined") return;
  const ticket = window.localStorage.getItem(HANDOVER_KEY);
  if (!ticket) return;
  try {
    await callRpc(supabase, "finish_handover", { secret_input: ticket });
    window.localStorage.removeItem(HANDOVER_KEY);
  } catch {
    // Kept for the next try.
  }
}

/** Signs out. An account keeps everything; it's there again after signing in. */
export async function signOut(supabase: Client): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

/**
 * Deletes the caller and everything of theirs, for good. `email` has to match
 * for an account; an anonymous visitor has none to type.
 */
export async function deleteMyAccount(supabase: Client, email: string | null): Promise<void> {
  await callRpc(supabase, "delete_my_account", { email_input: email });
  // The user is gone, so the server can't end the session anymore; drop it here.
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  forgetEverythingLocal();
}
