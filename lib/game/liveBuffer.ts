import type { GameAction } from "./reducer";

/**
 * Loading a fresh copy of the room takes a moment, and rows keep streaming in
 * meanwhile. The copy was made before those rows, so putting it in place would
 * wipe them out: a question asked right after a reconnect simply disappeared
 * for one player. This keeps what arrived during a load and applies it again
 * on top. Safe because every live action can be applied twice.
 */
export function createLiveBuffer(dispatch: (action: GameAction) => void, isCurrentCase: (puzzleId: string) => boolean) {
  let loading = 0;
  let during: GameAction[] = [];

  return {
    /** For everything that comes in over the live connection. */
    live(action: GameAction) {
      dispatch(action);
      if (loading > 0) during.push(action);
    },
    /** Wraps a load; `apply` puts the fetched rows in place. */
    async load<T>(fetching: Promise<T>, apply: (rows: T) => void): Promise<void> {
      loading++;
      try {
        apply(await fetching);
        for (const action of during) {
          const payload = action.payload as { puzzle_id?: string } | null;
          if (payload && typeof payload === "object" && "puzzle_id" in payload && payload.puzzle_id && !isCurrentCase(payload.puzzle_id)) continue;
          dispatch(action);
        }
      } finally {
        loading--;
        if (loading === 0) during = [];
      }
    },
  };
}
