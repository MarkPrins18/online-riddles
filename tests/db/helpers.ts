import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { createRoom, updateRoomSettings } from "@/lib/supabase/rooms";
import { joinRoom } from "@/lib/supabase/players";
import type { Room, RoomSettingsInput } from "@/types/room";
import { DEFAULT_SETTINGS } from "@/lib/game/settings";

/**
 * These tests talk to a real (local!) Supabase with schema.sql, the
 * migrations and nothing else loaded. They create users, rooms and cases, so
 * never point them at production. Run with `npm run test:db`.
 */
export const url = process.env.TEST_SUPABASE_URL ?? "";
const anonKey = process.env.TEST_SUPABASE_ANON_KEY ?? "";
const serviceKey = process.env.TEST_SUPABASE_SERVICE_KEY ?? "";
export const enabled = /^http:\/\/(127\.0\.0\.1|localhost)/.test(url) && !!anonKey && !!serviceKey;

export type Client = SupabaseClient<Database>;
const options = { auth: { persistSession: false, autoRefreshToken: false } };

export const admin = enabled ? (createClient(url, serviceKey, options) as SupabaseClient) : (null as never);

export async function newUser(): Promise<{ db: Client; userId: string }> {
  const db = createClient<Database>(url, anonKey, options);
  const { data, error } = await db.auth.signInAnonymously();
  if (error) throw error;
  return { db, userId: data.user!.id };
}

/** Someone signed in with an email address. */
export async function newAccount(): Promise<{ db: Client; userId: string; email: string }> {
  const email = `t-${crypto.randomUUID()}@example.com`;
  const made = await admin.auth.admin.createUser({ email, password: "voor-de-test-123", email_confirm: true });
  if (made.error) throw made.error;
  const db = createClient<Database>(url, anonKey, options);
  const { error } = await db.auth.signInWithPassword({ email, password: "voor-de-test-123" });
  if (error) throw error;
  return { db, userId: made.data.user!.id, email };
}
export type Seat = { db: Client; userId: string; playerId: string; name: string };

/** A room with real, separately signed-in players. The first one is the host. */
export async function newRoom(
  names: string[],
  settings: Partial<RoomSettingsInput> = {},
  users?: Array<{ db: Client; userId: string }>
): Promise<{ room: Room; seats: Seat[] }> {
  const people = users ?? (await Promise.all(names.map(() => newUser())));
  const hostId = crypto.randomUUID();
  const room = await createRoom(people[0].db, hostId);
  const seats: Seat[] = [];
  for (let i = 0; i < names.length; i++) {
    const p = await joinRoom(people[i].db, room.id, names[i], i === 0, people[i].userId, i === 0 ? hostId : undefined);
    seats.push({ ...people[i], playerId: p.id, name: names[i] });
  }
  await updateRoomSettings(people[0].db, room.id, { ...DEFAULT_SETTINGS, ...settings });
  return { room, seats };
}

export async function readRoom(roomId: string): Promise<Room> {
  const { data, error } = await admin.from("rooms").select("*").eq("id", roomId).single();
  if (error) throw error;
  return data as Room;
}

let packId: string | null = null;
let themeId: string | null = null;

/** Only the cases made by the current test file are eligible: they get their own theme. */
export async function testTheme(): Promise<string> {
  if (themeId) return themeId;
  const theme = await admin.from("themes").insert({}).select().single();
  if (theme.error) throw theme.error;
  themeId = theme.data.id as string;
  await admin.from("theme_translations").insert({
    theme_id: themeId, locale: "nl", name: `Test ${crypto.randomUUID()}`, status: "reviewed",
  });
  const pack = await admin.from("story_packs")
    .insert({ slug: `test-${crypto.randomUUID()}`, theme_id: themeId, is_published: true }).select().single();
  if (pack.error) throw pack.error;
  packId = pack.data.id as string;
  return themeId;
}

export async function newCase(values: Record<string, unknown> = {}): Promise<string> {
  await testTheme();
  const { data, error } = await admin.from("puzzles")
    .insert({ pack_id: packId, difficulty: "easy", mood: "mild", review_status: "edited", ...values }).select().single();
  if (error) throw error;
  const id = data.id as string;
  for (const locale of ["nl", "en"]) {
    await admin.from("puzzle_translations").insert({
      puzzle_id: id, locale, title: `Titel ${locale} ${id.slice(0, 4)}`, scenario: `Verhaal ${locale}`,
      solution: `GEHEIM ${locale}`, hint: "HINT", status: "reviewed",
    });
    await admin.from("case_facts").insert([
      { puzzle_id: id, locale, position: 0, kind: "core", text: `Kern A ${locale}` },
      { puzzle_id: id, locale, position: 1, kind: "core", text: `Kern B ${locale}` },
      { puzzle_id: id, locale, position: 2, kind: "detail", text: `Detail ${locale}` },
      { puzzle_id: id, locale, position: 3, kind: "hint", text: `Hint 1 ${locale}` },
    ]);
  }
  return id;
}

/** Leaves the database without test cases, so the site can be tried out on it afterwards. */
export async function removeTestCases(): Promise<void> {
  if (!enabled) return;
  // Rooms hold on to the case they played.
  await admin.from("rooms").delete().not("id", "is", null);
  for (const table of ["puzzles", "story_packs"]) {
    const { error } = await admin.from(table).delete().like("slug", "test-%");
    if (error) throw error;
  }
}
