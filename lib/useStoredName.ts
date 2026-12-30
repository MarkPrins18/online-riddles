import { useState, useSyncExternalStore } from "react";
import { getStoredName } from "./session";

const noop = () => () => {};

/**
 * A name field that starts with the name you last played under. Read through
 * useSyncExternalStore, so the server and the first client render agree and
 * the stored name appears right after.
 */
export function useStoredName(): [string, (name: string) => void] {
  const stored = useSyncExternalStore(noop, getStoredName, () => "");
  const [typed, setTyped] = useState<string | null>(null);
  return [typed ?? stored, setTyped];
}
