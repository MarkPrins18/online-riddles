import { createClient } from "@/lib/supabase/client";
import { ensureAnonymousSession } from "@/lib/supabase/authSession";
import { createRoom, setRematchCode, updateRoomSettings } from "@/lib/supabase/rooms";
import { joinRoom } from "@/lib/supabase/players";
import { settingsFromRoom } from "@/lib/game/rematch";
import { storePlayerId } from "@/lib/session";
import type { Room } from "@/types/room";

/**
 * Host side of a rematch: a brand-new room (fresh scores, fresh case log)
 * with the finished room's settings, the host already seated in it, and the
 * old room pointing at it so the other players can follow. Returns the new
 * room's code to navigate to.
 *
 * Settings are written only after the host has joined — the rooms update
 * policy checks is_room_host, which needs the host's player row to exist.
 */
export async function startRematch(oldRoom: Room, hostName: string): Promise<string> {
  const supabase = createClient();
  const userId = await ensureAnonymousSession(supabase);
  const hostId = crypto.randomUUID();
  const room = await createRoom(supabase, hostId);
  const player = await joinRoom(supabase, room.id, hostName, true, userId, hostId);
  storePlayerId(room.code, player.id);

  const settings = settingsFromRoom(oldRoom);
  if (settings) await updateRoomSettings(supabase, room.id, settings);

  await setRematchCode(supabase, oldRoom.id, room.code);
  return room.code;
}
