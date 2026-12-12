import type { SnipperCard, SnipperCardHand, SnipperCardPlay } from "@/types/snippers";

// Mirrors supabase/schema.sql: snippers_card_price and the freeze check in
// snippers_question_rules. The database enforces all of it; these are only
// for showing prices and disabling buttons.
export const SNIPPER_CARDS: SnipperCard[] = ["whisper", "burglary", "freeze", "cheat"];
export const SNIPPER_CARD_PRICES: Record<SnipperCard, number> = {
  whisper: 1,
  burglary: 3,
  freeze: 2,
  cheat: 2,
};
export const SNIPPER_CARD_EMOJI: Record<SnipperCard, string> = {
  whisper: "🤫",
  burglary: "🕵️",
  freeze: "🧊",
  cheat: "📝",
};
export const FREEZE_SECONDS = 30;

export const SNIPPERS_ERROR_FROZEN = "SN003";
export const SNIPPERS_ERROR_CARD_PLAYED = "SN004";
export const SNIPPERS_ERROR_NOTHING_TO_STEAL = "SN005";

/** Whether I still hold this card as my unused free card. */
export function isFreeCard(hand: SnipperCardHand | null, card: SnipperCard): boolean {
  return hand !== null && hand.card === card && !hand.used;
}

/** Coins this card costs me right now (0 when it's my free card). */
export function cardCost(hand: SnipperCardHand | null, card: SnipperCard): number {
  return isFreeCard(hand, card) ? 0 : SNIPPER_CARD_PRICES[card];
}

export function hasPlayedCard(plays: SnipperCardPlay[], playerId: string, card: SnipperCard): boolean {
  return plays.some((p) => p.player_id === playerId && p.card === card);
}

/** Whether I can afford a card. A whisper also needs the question's own coin on top. */
export function canAffordCard(coins: number, hand: SnipperCardHand | null, card: SnipperCard): boolean {
  return coins >= cardCost(hand, card) + (card === "whisper" ? 1 : 0);
}

/** Seconds I stay frozen (no asking), 0 when not frozen. */
export function secondsFrozen(plays: SnipperCardPlay[], playerId: string, now: number): number {
  const until = plays
    .filter((p) => p.card === "freeze" && p.target_player_id === playerId)
    .map((p) => new Date(p.created_at).getTime() + FREEZE_SECONDS * 1000)
    .reduce((max, t) => Math.max(max, t), 0);
  return Math.max(0, Math.ceil((until - now) / 1000));
}

/** The SQLSTATE a Snippers RPC/insert raised (CN001, SN003, ...), if any. */
export function snippersErrorCode(error: unknown): string | null {
  return error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : null;
}
