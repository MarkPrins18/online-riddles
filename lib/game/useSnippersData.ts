import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Room } from "@/types/room";
import type {
  SnipperAttempt,
  SnipperCardHand,
  SnipperCardPlay,
  SnipperFragment,
  SnipperLieFlag,
  SnipperOptions,
} from "@/types/snippers";
import {
  getCardPlays,
  getMyCardHand,
  getSnipperAttempts,
  getSnipperLieFlags,
  getSnippers,
  getSnippersOptions,
} from "@/lib/supabase/snippers";

type Client = SupabaseClient<Database>;

// Each fetched list is stored with the key it was fetched for, and only
// read back while that key still matches — so a new round never briefly
// shows the previous round's fragments, and nothing has to be reset
// synchronously inside an effect.
type Keyed<T> = { key: string; value: T };

/** A card play that arrived live, with when this client saw it (for the announcement). */
export type LiveCardPlay = { play: SnipperCardPlay; seenAt: number };

function current<T>(entry: Keyed<T> | null, key: string, fallback: T): T {
  return entry && entry.key === key ? entry.value : fallback;
}

/**
 * Everything Snippers needs beyond the shared game state: my fragments (or,
 * once revealed, everyone's), the solve options, and the live feeds of
 * solve attempts, lie flags and chaos-card plays.
 */
export function useSnippersData(supabase: Client, room: Room, locale: string, playerId: string | null) {
  const isRevealed = room.status === "revealed" || room.status === "finished";
  const roundKey = `${room.id}:${room.round}:${room.current_puzzle_id}`;
  const fragmentsKey = `${roundKey}:${isRevealed ? "all" : "mine"}:${locale}`;
  const optionsKey = `${roundKey}:${locale}`;

  const [fragments, setFragments] = useState<Keyed<SnipperFragment[]> | null>(null);
  const [options, setOptions] = useState<Keyed<SnipperOptions[]> | null>(null);
  const [attempts, setAttempts] = useState<Keyed<SnipperAttempt[]> | null>(null);
  const [flags, setFlags] = useState<Keyed<SnipperLieFlag[]> | null>(null);
  const [hand, setHand] = useState<Keyed<SnipperCardHand | null> | null>(null);
  const [plays, setPlays] = useState<Keyed<SnipperCardPlay[]> | null>(null);
  const [latestPlay, setLatestPlay] = useState<LiveCardPlay | null>(null);
  // Bumped when one of my own cards lands: a burglary adds a fragment, a
  // cheat strikes an option, and any card can use up my free hand card.
  // Not part of the keys, so the current lists stay on screen meanwhile.
  const [refresh, setRefresh] = useState(0);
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
  }, [supabase, room.id, locale, fragmentsKey, refresh]);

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
  }, [supabase, room.id, locale, optionsKey, refresh]);

  useEffect(() => {
    let cancelled = false;
    getMyCardHand(supabase, room.id, room.round)
      .then((value) => {
        if (!cancelled) setHand({ key: roundKey, value });
      })
      .catch((err) => {
        if (!cancelled) setError(String(err?.message ?? err));
      });
    return () => {
      cancelled = true;
    };
  }, [supabase, room.id, room.round, roundKey, refresh]);

  // Attempts and flags: one fetch per round, then live inserts. Only
  // inserts ever happen on these tables (both are append-only).
  useEffect(() => {
    let cancelled = false;
    const round = room.round;

    Promise.all([
      getSnipperAttempts(supabase, room.id, round),
      getSnipperLieFlags(supabase, room.id),
      getCardPlays(supabase, room.id, round),
    ])
      .then(([attemptRows, flagRows, playRows]) => {
        if (cancelled) return;
        setAttempts({ key: roundKey, value: attemptRows });
        setFlags({ key: roundKey, value: flagRows });
        // Merge: a live insert may have landed before this fetch returned.
        setPlays((prev) => {
          const live = prev && prev.key === roundKey ? prev.value : [];
          const extra = live.filter((p) => !playRows.some((r) => r.id === p.id));
          return { key: roundKey, value: [...playRows, ...extra] };
        });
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
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "snipper_card_plays", filter: `room_id=eq.${room.id}` },
        (payload) => {
          const play = payload.new as SnipperCardPlay;
          if (play.round !== round) return;
          setPlays((prev) => {
            const list = prev && prev.key === roundKey ? prev.value : [];
            if (list.some((p) => p.id === play.id)) return prev;
            return { key: roundKey, value: [...list, play] };
          });
          setLatestPlay({ play, seenAt: Date.now() });
          if (play.player_id === playerId) setRefresh((n) => n + 1);
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [supabase, room.id, room.round, roundKey, playerId]);

  return {
    fragments: current(fragments, fragmentsKey, [] as SnipperFragment[]),
    fragmentsLoaded: fragments?.key === fragmentsKey,
    options: current(options, optionsKey, [] as SnipperOptions[]),
    attempts: current(attempts, roundKey, [] as SnipperAttempt[]),
    flags: current(flags, roundKey, [] as SnipperLieFlag[]),
    hand: current(hand, roundKey, null as SnipperCardHand | null),
    plays: current(plays, roundKey, [] as SnipperCardPlay[]),
    latestPlay: latestPlay && latestPlay.play.round === room.round ? latestPlay : null,
    /** Refetch fragments, options and hand right away (after playing a card myself). */
    refreshCards: () => setRefresh((n) => n + 1),
    error,
  };
}
