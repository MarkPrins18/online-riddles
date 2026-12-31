import { performance } from "node:perf_hooks";
import { createClient, type RealtimeChannel } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { DEFAULT_SETTINGS } from "@/lib/game/settings";
import { beginCase, resolveCase, setFactFound } from "@/lib/supabase/caseFlow";
import { joinRoom } from "@/lib/supabase/players";
import { answerQuestion, askQuestion } from "@/lib/supabase/questions";
import { createRoom, updateRoomSettings } from "@/lib/supabase/rooms";
import { subscribeToRoom, unsubscribeFromRoom } from "@/lib/realtime/room-channel";
import type { Client } from "@/lib/supabase/rpc";

/**
 * Many rooms playing at the same time, the way real phones do it: every player
 * has their own session and their own live connection, and the test checks for
 * every single event whether everyone in that room got it, and how long that
 * took.
 *
 *   npm run test:load -- <rooms> <players per room> <questions per case> <seconds between questions>
 *
 * The default pause is a stress test; 8 or more comes close to real people.
 *
 * Only against a local Supabase (same TEST_SUPABASE_* variables as test:db):
 * it creates users and rooms, and would eat the quota of a real project.
 */
const url = process.env.TEST_SUPABASE_URL ?? "";
const key = process.env.TEST_SUPABASE_ANON_KEY ?? "";
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(url) || !key) {
  console.error("Zet TEST_SUPABASE_URL en TEST_SUPABASE_ANON_KEY op een lokale Supabase.");
  process.exit(1);
}
const [ROOMS = 20, PLAYERS = 5, QUESTIONS = 6, PAUSE = 0.5] = process.argv.slice(2).map(Number);
const CASES = 2;
const LATE_MS = 10_000;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const percentile = (list: number[], p: number) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))] ?? 0;
const latency: Record<string, number[]> = {};
const calls: Record<string, number[]> = {};
const problems: string[] = [];
let missed = 0;
let expected = 0;

async function timed<T>(name: string, work: () => Promise<T>): Promise<T> {
  const start = performance.now();
  try {
    return await work();
  } catch (error) {
    problems.push(`${name}: ${(error as { message?: string }).message ?? error}`);
    throw error;
  } finally {
    (calls[name] ??= []).push(performance.now() - start);
  }
}

/** What one phone has received, so others can wait for it. */
class Seen {
  private at = new Map<string, number>();
  mark(event: string) {
    if (!this.at.has(event)) this.at.set(event, performance.now());
  }
  time(event: string) {
    return this.at.get(event);
  }
}
type Phone = { db: Client; id: string; name: string; seen: Seen; channel: RealtimeChannel };

/** Did everyone in the room get this, and after how long? */
async function everyoneSees(phones: Phone[], kind: string, event: string, since: number) {
  expected += phones.length;
  const deadline = performance.now() + LATE_MS;
  while (performance.now() < deadline && phones.some((p) => p.seen.time(event) === undefined)) await wait(10);
  for (const p of phones) {
    const at = p.seen.time(event);
    if (at === undefined) {
      missed++;
      problems.push(`${kind} niet aangekomen bij ${p.name}`);
    } else (latency[kind] ??= []).push(at - since);
  }
}

async function phone(roomId: string, index: number, hostId?: string): Promise<Phone> {
  const db = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data } = await timed("inloggen", async () => {
    const result = await db.auth.signInAnonymously();
    if (result.error) throw result.error;
    return result;
  });
  let room = roomId;
  if (hostId) room = (await timed("kamer maken", () => createRoom(db, hostId))).id;
  const name = `Speler ${index}`;
  const player = await timed("meedoen", () => joinRoom(db, room, name, !!hostId, data.user!.id, hostId));
  await db.realtime.setAuth();
  const seen = new Seen();
  let channel!: RealtimeChannel;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("live verbinding kwam niet op gang")), 20_000);
    channel = subscribeToRoom(db, room, {
      onStreaming: () => {
        clearTimeout(timer);
        resolve();
      },
      onRoomUpdate: (r) => seen.mark(`room:${r.status}:${r.round}:${r.current_puzzle_id}`),
      onQuestionInsert: (q) => seen.mark(`vraag:${q.id}`),
      onQuestionUpdate: (q) => q.answer && seen.mark(`antwoord:${q.id}`),
    });
  });
  return { db, id: player.id, name, seen, channel };
}

async function playRoom(): Promise<void> {
  const hostId = crypto.randomUUID();
  const host = await phone("", 0, hostId);
  const roomId = host.channel.topic.split(":").pop()!;
  const guests = await Promise.all(Array.from({ length: PLAYERS - 1 }, (_, i) => phone(roomId, i + 1)));
  const phones = [host, ...guests];
  await updateRoomSettings(host.db, roomId, { ...DEFAULT_SETTINGS, maxRounds: CASES });

  let previous: string | null = null;
  for (let round = 0; round < CASES; round++) {
    let since = performance.now();
    await timed("zaak starten", () => beginCase(host.db, roomId, round === 0 ? "start" : "next", { expectedPuzzleId: previous }));
    const { data: room } = await host.db.from("rooms").select("*").eq("id", roomId).single();
    const caseId = room!.current_puzzle_id!;
    await everyoneSees(phones, "nieuwe zaak", `room:playing:${round}:${caseId}`, since);
    const narrator = phones.find((p) => p.id === room!.narrator_id)!;
    const askers = phones.filter((p) => p !== narrator);

    for (let q = 0; q < QUESTIONS; q += askers.length) {
      // Everyone blurts something out at once, as people do.
      await Promise.all(askers.slice(0, QUESTIONS - q).map(async (asker, i) => {
        since = performance.now();
        const asked = await timed("vraag stellen", () =>
          askQuestion(asker.db, { roomId, puzzleId: caseId, playerId: asker.id, playerName: asker.name, text: `Vraag ${q + i}?`, round }));
        await everyoneSees(phones, "vraag", `vraag:${asked.id}`, since);
        const answeredAt = performance.now();
        await timed("antwoorden", () => answerQuestion(narrator.db, asked.id, i % 2 ? "yes" : "no"));
        await everyoneSees(phones, "antwoord", `antwoord:${asked.id}`, answeredAt);
      }));
      await wait(PAUSE * 1000 * (0.4 + Math.random() * 1.2));
    }
    await timed("feit afvinken", () => setFactFound(narrator.db, roomId, 0, true));
    // The narrator taps twice, and it still counts once.
    since = performance.now();
    await timed("onthullen", () => Promise.all([1, 2].map(() => resolveCase(narrator.db, { roomId, puzzleId: caseId, solved: true, locale: "nl" }))));
    await everyoneSees(phones, "onthulling", `room:revealed:${round}:${caseId}`, since);
    previous = caseId;
  }

  // Do all phones agree with the database on how it went?
  const [{ data: questions }, { data: log }] = await Promise.all([
    host.db.from("questions").select("id").eq("room_id", roomId),
    host.db.from("case_log").select("id").eq("room_id", roomId),
  ]);
  if (log?.length !== CASES) problems.push(`${log?.length} zaken in het logboek in plaats van ${CASES}`);
  for (const p of phones) {
    const got = questions!.filter((x) => p.seen.time(`vraag:${x.id}`) !== undefined).length;
    if (got !== questions!.length) problems.push(`${p.name} kreeg ${got} van ${questions!.length} vragen`);
  }
  for (const p of phones) unsubscribeFromRoom(p.channel);
  await Promise.all(phones.map((p) => p.db.removeAllChannels()));
}

async function main() {
  console.log(`${ROOMS} kamers, ${PLAYERS} spelers per kamer (${ROOMS * PLAYERS} live verbindingen), ${CASES} zaken met ${QUESTIONS} vragen, ${PAUSE} s ertussen\n`);
  const start = performance.now();
  const results = await Promise.allSettled(Array.from({ length: ROOMS }, async (_, i) => {
    await wait(i * Math.max(60, (PAUSE * 1000) / 10)); // rooms don't start in the same millisecond
    await playRoom();
  }));
  const failed = results.filter((r) => r.status === "rejected");
  for (const f of failed) problems.push(`kamer afgebroken: ${(f as PromiseRejectedResult).reason?.message ?? "?"}`);

  const table = (title: string, data: Record<string, number[]>) => {
    console.log(`${title.padEnd(26)} aantal     p50     p95     max (ms)`);
    for (const [name, list] of Object.entries(data)) {
      console.log(`  ${name.padEnd(24)} ${String(list.length).padStart(6)} ${percentile(list, 0.5).toFixed(0).padStart(7)} ${percentile(list, 0.95).toFixed(0).padStart(7)} ${Math.max(...list).toFixed(0).padStart(7)}`);
    }
    console.log();
  };
  table("Van tik tot elk scherm", latency);
  table("Database-aanroepen", calls);
  console.log(`Kamers klaar: ${ROOMS - failed.length} van ${ROOMS} in ${((performance.now() - start) / 1000).toFixed(1)} s`);
  console.log(`Live berichten: ${expected - missed} van ${expected} aangekomen`);
  const counted = new Map<string, number>();
  for (const p of problems) counted.set(p.replace(/Speler \d+/, "een speler"), (counted.get(p.replace(/Speler \d+/, "een speler")) ?? 0) + 1);
  for (const [text, n] of counted) console.log(`✗ ${n}x ${text}`);
  process.exit(problems.length > 0 ? 1 : 0);
}
void main();
