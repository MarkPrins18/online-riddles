const STORAGE_PREFIX = "detective-nights:player:";
const LAST_ROOM_KEY = "detective-nights:last-room";
const ROOM_LIFETIME_MS = 23 * 60 * 60 * 1000;

export function getStoredPlayerId(roomCode: string): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(STORAGE_PREFIX + roomCode.toUpperCase());
}

export function storePlayerId(roomCode: string, playerId: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_PREFIX + roomCode.toUpperCase(), playerId);
  window.localStorage.setItem(LAST_ROOM_KEY, JSON.stringify({ code: roomCode.toUpperCase(), at: Date.now() }));
}

export function clearStoredPlayerId(roomCode: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(STORAGE_PREFIX + roomCode.toUpperCase());
  if (getLastRoomCode() === roomCode.toUpperCase()) window.localStorage.removeItem(LAST_ROOM_KEY);
}

/** The room this browser was last in, for "back to your room". Rooms are gone after a day. */
export function getLastRoomCode(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const last = JSON.parse(window.localStorage.getItem(LAST_ROOM_KEY) ?? "null") as { code: string; at: number } | null;
    return last && Date.now() - last.at < ROOM_LIFETIME_MS ? last.code : null;
  } catch {
    return null;
  }
}

const NAME_KEY = "detective-nights:name";

/** The name you last played under, so you don't type it again for every room. */
export function getStoredName(): string {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(NAME_KEY) ?? "";
}

export function storeName(name: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(NAME_KEY, name);
}

/** Everything this site kept in the browser, for someone who just deleted their data. The language cookie stays. */
export function forgetEverythingLocal(): void {
  if (typeof window === "undefined") return;
  for (const key of Object.keys(window.localStorage)) {
    if (key.startsWith("detective-nights:") || key.startsWith("ors-")) window.localStorage.removeItem(key);
  }
}
