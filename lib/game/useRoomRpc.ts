import { useCallback, useEffect, useRef, useState } from "react";
import type { Room } from "@/types/room";

/**
 * Keeps the result of a room-scoped RPC fresh. Some things (key facts, witness
 * votes) can't be read from a table, so there's no realtime event for them;
 * instead the database bumps `rooms.live_rev`, which every client already
 * receives. Refetches on that, on a new case, and when `extraKey` changes
 * (e.g. becoming narrator, which changes what you may see).
 */
export function useRoomRpc<T>(
  room: Room | null,
  load: () => Promise<T>,
  extraKey: string = ""
): { data: T | null; refresh: () => Promise<void>; failed: boolean } {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });
  // Answers can overtake each other; only the most recent request counts.
  const requestRef = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++requestRef.current;
    try {
      const result = await loadRef.current();
      if (request !== requestRef.current) return;
      setData(result);
      setFailed(false);
    } catch {
      if (request === requestRef.current) setFailed(true);
    }
  }, []);

  const key = room ? `${room.id}:${room.current_puzzle_id}:${room.status}:${room.live_rev}:${extraKey}` : null;
  useEffect(() => {
    if (!key) return;
    refresh();
  }, [key, refresh]);

  return { data, refresh, failed };
}
