import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Room } from "@/types/room";
import type { SnipperAttempt, SnipperFragment, SnipperLieFlag, SnipperOptions } from "@/types/snippers";
import { getSnipperAttempts, getSnipperLieFlags, getSnippers, getSnippersOptions } from "@/lib/supabase/snippers";

type Client = SupabaseClient<Database>;

// Each fetched list is stored with the key it was fetched for, and only
// read back while that key still matches — so a new round never briefly
// shows the previous round's fragments, and nothing has to be reset
// synchronously inside an effect.
type Keyed<T> = { key: string; value: T };

function current<T>(entry: Keyed<T> | null, key: string, fallback: T): T {
  return entry && entry.key === key ? entry.value : fallback;
}

/**
 * Everything Snippers needs beyond the shared game state: my fragments (or,
 * once revealed, everyone's), the solve options, and the live feeds of
 * solve attempts and lie flags.
 */
export function useSnippersData(supabase: Client, room: Room, locale: string) {
  const isRevealed = room.status === "revealed" || room.status === "finished";
  const roundKey = `${room.id}:${room.round}:${room.current_puzzle_id}`;
  const fragmentsKey = `${roundKey}:${isRevealed ? "all" : "mine"}:${locale}`;
  const optionsKey = `${roundKey}:${locale}`;

  const [fragments, setFragments] = useState<Keyed<SnipperFragment[]> | null>(null);
  const [options, setOptions] = useState<Keyed<SnipperOptions[]> | null>(null);
  const [attempts, setAttempts] = useState<Keyed<SnipperAttempt[]> | null>(null);
  const [flags, setFlags] = useState<Keyed<SnipperLieFlag[]> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getSnippers(supabase, room.id, locale)
      .then((value) => {
        if (!cancelled) setFragments({ key: fragmentsKey, value });
      })
      .catch((err) => {
        if (!cancelled) setError(String(err?.message ?? err));
      });
    return () => {
      cancelled = true;
    };
  }, [supabase, room.id, locale, fragmentsKey]);

  useEffect(() => {
    let cancelled = false;
    getSnippersOptions(supabase, room.id, locale)
      .then((value) => {
        if (!cancelled) setOptions({ key: optionsKey, value });
      })
      .catch((err) => {
        if (!cancelled) setError(String(err?.message ?? err));
      });
    return () => {
      cancelled = true;
    };
  }, [supabase, room.id, locale, optionsKey]);

  // Attempts and flags: one fetch per round, then live inserts. Only
  // inserts ever happen on these tables (both are append-only).
  useEffect(() => {
    let cancelled = false;
    const round = room.round;

    Promise.all([getSnipperAttempts(supabase, room.id, round), getSnipperLieFlags(supabase, room.id)])
      .then(([attemptRows, flagRows]) => {
        if (cancelled) return;
        setAttempts({ key: roundKey, value: attemptRows });
        setFlags({ key: roundKey, value: flagRows });
      })
      .catch((err) => {
        if (!cancelled) setError(String(err?.message ?? err));
      });

    const channel = supabase
      .channel(`snippers:${room.id}:${round}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "snipper_attempts", filter: `room_id=eq.${room.id}` },
        (payload) => {
          const attempt = payload.new as SnipperAttempt;
          if (attempt.round !== round) return;
          setAttempts((prev) => {
            const list = prev && prev.key === roundKey ? prev.value : [];
            if (list.some((a) => a.id === attempt.id)) return prev;
            return { key: roundKey, value: [...list, attempt] };
          });
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "snipper_lie_flags", filter: `room_id=eq.${room.id}` },
        (payload) => {
          const flag = payload.new as SnipperLieFlag;
          setFlags((prev) => {
            const list = prev && prev.key === roundKey ? prev.value : [];
            if (list.some((f) => f.question_id === flag.question_id && f.voter_id === flag.voter_id)) return prev;
            return { key: roundKey, value: [...list, flag] };
          });
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [supabase, room.id, room.round, roundKey]);

  return {
    fragments: current(fragments, fragmentsKey, [] as SnipperFragment[]),
    fragmentsLoaded: fragments?.key === fragmentsKey,
    options: current(options, optionsKey, [] as SnipperOptions[]),
    attempts: current(attempts, roundKey, [] as SnipperAttempt[]),
    flags: current(flags, roundKey, [] as SnipperLieFlag[]),
    error,
  };
}
