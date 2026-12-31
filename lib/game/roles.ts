export type NarratorSelection = { mode: "auto" } | { mode: "manual"; playerId: string };

// With fewer, there's only one possible saboteur once the Narrator is
// excluded, so the database leaves the role out for that case.
export const MIN_PLAYERS_FOR_SABOTEUR_MODE = 4;
