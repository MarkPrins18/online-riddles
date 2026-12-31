import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { beginCase, declareKnownCase, extendRound, finishGame, getCaseProgress, rejectGuess, resolveCase, setFactFound } from "@/lib/supabase/caseFlow";
import { getRoomPuzzle } from "@/lib/supabase/puzzles";
import { askQuestion, answerQuestion } from "@/lib/supabase/questions";
import { submitGuess } from "@/lib/supabase/guesses";
import { claimNarrator, joinRoom, leaveRoom } from "@/lib/supabase/players";
import { castAccusationVote } from "@/lib/supabase/roundAccusations";
import { admin, enabled, newCase, newRoom, newUser, readRoom, testTheme, type Seat, removeTestCases } from "./helpers";

afterAll(removeTestCases);

const locale = "nl";

describe.skipIf(!enabled)("a classic evening", () => {
  let theme: string;
  let cases: string[];
  beforeAll(async () => {
    theme = await testTheme();
    cases = await Promise.all([newCase(), newCase(), newCase(), newCase({ difficulty: "hard" })]);
  });
  const filter = () => ({ packThemeFilter: [theme] });
  const narratorOf = async (roomId: string, seats: Seat[]) => {
    const room = await readRoom(roomId);
    return { room, narrator: seats.find((s) => s.playerId === room.narrator_id)!, raders: seats.filter((s) => s.playerId !== room.narrator_id) };
  };

  it("keeps what a room says to itself inside the room", async () => {
    const { room, seats } = await newRoom(["Ann", "Bo"], filter());
    const outsider = await newUser();
    await beginCase(seats[0].db, room.id, "start");
    const { room: now, raders } = await narratorOf(room.id, seats);
    await askQuestion(raders[0].db, { roomId: room.id, puzzleId: now.current_puzzle_id!, playerId: raders[0].playerId, playerName: raders[0].name, text: "Iets persoonlijks?", round: 0 });
    await raders[0].db.from("chat_messages").insert({ room_id: room.id, player_id: raders[0].playerId, player_name: raders[0].name, text: "geheim" } as never);
    for (const table of ["questions", "chat_messages", "hints", "guesses"] as const) {
      const { data } = await outsider.db.from(table).select("*").eq("room_id", room.id);
      expect(data, table).toEqual([]);
    }
    expect((await seats[1].db.from("questions").select("*").eq("room_id", room.id)).data).toHaveLength(1);
    expect((await seats[1].db.from("chat_messages").select("*").eq("room_id", room.id)).data).toHaveLength(1);
  });

  it("lets every detective vote on the saboteur after the reveal, and nobody before it", async () => {
    const { room, seats } = await newRoom(["Ann", "Bo", "Cis", "Dex"], { ...filter(), saboteurMode: true });
    await beginCase(seats[0].db, room.id, "start");
    const { room: now, narrator, raders } = await narratorOf(room.id, seats);
    expect(now.round_has_saboteur).toBe(true);
    const vote = (seat: Seat, target: Seat) => castAccusationVote(seat.db, { roomId: room.id, round: 0, voterId: seat.playerId, targetId: target.playerId });
    await expect(vote(raders[0], raders[1])).rejects.toBeTruthy();
    await resolveCase(narrator.db, { roomId: room.id, puzzleId: now.current_puzzle_id!, solved: true, locale });
    for (const [i, seat] of raders.entries()) await vote(seat, raders[(i + 1) % 3]);
    await expect(vote(narrator, raders[0])).rejects.toBeTruthy();
    const { count } = await admin.from("round_accusations").select("*", { count: "exact", head: true }).eq("room_id", room.id);
    expect(count).toBe(3);
  });

  it("never repeats a case for the same people, not even in a new room", async () => {
    const { room, seats } = await newRoom(["Ann", "Bo"], filter());
    const seen: string[] = [];
    await beginCase(seats[0].db, room.id, "start");
    for (let i = 0; i < 2; i++) {
      const now = await readRoom(room.id);
      expect(now.case_is_repeat).toBe(false);
      seen.push(now.current_puzzle_id!);
      await resolveCase(seats[0].db, { roomId: room.id, puzzleId: now.current_puzzle_id!, solved: false, locale });
      await beginCase(seats[0].db, room.id, "next", { expectedPuzzleId: now.current_puzzle_id });
    }
    // Two of the four are seen (the third was only started). A brand-new room
    // with one of the same people and one newcomer skips those two.
    const { room: second, seats: others } = await newRoom(["Ann", "Cis"], filter(), [seats[0], await newUser()]);
    await beginCase(others[0].db, second.id, "start");
    const next = await readRoom(second.id);
    expect(seen).not.toContain(next.current_puzzle_id);
    expect(next.case_is_repeat).toBe(false);
  });

  it("says so honestly once everything suitable was seen, and starts with the oldest", async () => {
    const { room, seats } = await newRoom(["Ann", "Bo"], filter());
    await admin.from("seen_cases").insert(
      cases.map((id, i) => ({ user_id: seats[1].userId, puzzle_id: id, seen_at: new Date(Date.UTC(2026, 0, 10 + i)).toISOString() }))
    );
    await beginCase(seats[0].db, room.id, "start");
    const now = await readRoom(room.id);
    expect(now.case_is_repeat).toBe(true);
    expect(now.current_puzzle_id).toBe(cases[0]);
  });

  it("keeps the mood filter even if that leaves nothing", async () => {
    const { room, seats } = await newRoom(["Ann", "Bo"], { ...filter(), moodFilter: "family" });
    await expect(beginCase(seats[0].db, room.id, "start")).rejects.toMatchObject({ code: "RM003" });
    expect((await readRoom(room.id)).status).toBe("lobby");
  });

  it("starts exactly one case when several clicks arrive at once", async () => {
    const { room, seats } = await newRoom(["Ann", "Bo", "Cis"], filter());
    await Promise.all([1, 2, 3, 4].map(() => beginCase(seats[0].db, room.id, "start")));
    const first = await readRoom(room.id);
    expect(first.played_puzzle_ids).toHaveLength(1);
    await Promise.all([1, 2, 3].map(() => resolveCase(seats[0].db, { roomId: room.id, puzzleId: first.current_puzzle_id!, solved: true, locale })));
    await Promise.all([1, 2, 3].map(() => beginCase(seats[0].db, room.id, "next", { expectedPuzzleId: first.current_puzzle_id })));
    const second = await readRoom(room.id);
    expect(second.round).toBe(1);
    expect(second.played_puzzle_ids).toHaveLength(2);
    expect(second.narrator_id).not.toBe(first.narrator_id);
    const { data: log } = await admin.from("case_log").select("*").eq("room_id", room.id);
    expect(log).toHaveLength(1);
  });

  it("shows the solution, facts and hints to the narrator only, until the reveal", async () => {
    const { room, seats } = await newRoom(["Ann", "Bo", "Cis"], filter());
    await beginCase(seats[0].db, room.id, "start");
    const { room: now, narrator, raders } = await narratorOf(room.id, seats);
    const mine = await getRoomPuzzle(narrator.db, room.id, locale);
    const theirs = await getRoomPuzzle(raders[0].db, room.id, locale);
    expect(mine?.solution).toContain("GEHEIM");
    expect(theirs?.solution).toBeNull();
    expect(theirs?.hint).toBeNull();

    const before = await getCaseProgress(raders[0].db, room.id, locale);
    expect(before).toMatchObject({ total: 2, facts: [], hints: [] });
    expect((await getCaseProgress(narrator.db, room.id, locale)).hints).toHaveLength(1);

    await setFactFound(narrator.db, room.id, 1, true);
    const after = await getCaseProgress(raders[0].db, room.id, locale);
    expect(after.facts.map((f) => f.text)).toEqual(["Kern B nl"]);
    await expect(setFactFound(raders[0].db, room.id, 0, true)).rejects.toBeTruthy();

    // Direct table access gives nothing away either.
    for (const table of ["case_facts", "puzzle_translations", "witness_statements", "theory_questions"] as const) {
      const { data } = await (raders[0].db as unknown as typeof admin).from(table).select("*");
      expect(data ?? []).toEqual([]);
    }
    const { data: publicRows } = await (raders[0].db as unknown as typeof admin)
      .from("puzzle_translations_public").select("*").eq("puzzle_id", now.current_puzzle_id!);
    expect(JSON.stringify(publicRows)).not.toMatch(/GEHEIM|HINT/);

    await resolveCase(narrator.db, { roomId: room.id, puzzleId: now.current_puzzle_id!, solved: false, locale });
    expect((await getRoomPuzzle(raders[0].db, room.id, locale))?.solution).toContain("GEHEIM");
  });

  it("does not let a rader reveal, or a host peek by pointing the room at a secret case", async () => {
    const { room, seats } = await newRoom(["Ann", "Bo", "Cis"], filter());
    await beginCase(seats[0].db, room.id, "start");
    const { room: now, raders } = await narratorOf(room.id, seats);
    const plain = raders.find((r) => r.playerId !== now.host_id)!;
    await expect(resolveCase(plain.db, { roomId: room.id, puzzleId: now.current_puzzle_id!, solved: true, locale })).rejects.toBeTruthy();
    const secret = await newCase({ kind: "weekly", publish_at: "2099-01-01T00:00:00Z" });
    await (seats[0].db as unknown as typeof admin).from("rooms").update({ current_puzzle_id: secret, status: "revealed" }).eq("id", room.id);
    expect((await readRoom(room.id)).current_puzzle_id).toBe(now.current_puzzle_id);
  });

  it("accepts a theory, and only counts points when the group asked for them", async () => {
    for (const competitive of [false, true]) {
      const { room, seats } = await newRoom(["Ann", "Bo", "Cis"], { ...filter(), competitive });
      await beginCase(seats[0].db, room.id, "start");
      const { room: now, narrator, raders } = await narratorOf(room.id, seats);
      const guess = (seat: Seat, text: string) => submitGuess(seat.db, { roomId: room.id, puzzleId: now.current_puzzle_id!, playerId: seat.playerId, playerName: seat.name, text });
      const wrong = await guess(raders[0], "Buitenaardse wezens");
      await rejectGuess(narrator.db, wrong.id, locale);
      const right = await guess(raders[1], "Kern A en B");
      await resolveCase(narrator.db, { roomId: room.id, puzzleId: now.current_puzzle_id!, solved: true, guessId: right.id, locale });
      const { data: players } = await admin.from("players").select("id, score").eq("room_id", room.id);
      const score = (id: string) => players!.find((p) => p.id === id)!.score;
      if (competitive) {
        expect(score(narrator.playerId)).toBe(100);
        expect(score(raders[1].playerId)).toBeGreaterThan(score(raders[0].playerId));
      } else {
        expect(players!.every((p) => p.score === 0)).toBe(true);
      }
      const { data: log } = await admin.from("case_log").select("*").eq("room_id", room.id).single();
      expect(log).toMatchObject({ outcome: "solved", solver_name: raders[1].name, facts_total: 2 });
    }
  });

  it("reveals the case when hardcore lives run out, instead of ending without an answer", async () => {
    const { room, seats } = await newRoom(["Ann", "Bo"], { ...filter(), hardcoreMode: true, teamLives: 1 });
    await beginCase(seats[0].db, room.id, "start");
    const { room: now, narrator, raders } = await narratorOf(room.id, seats);
    const g = await submitGuess(raders[0].db, { roomId: room.id, puzzleId: now.current_puzzle_id!, playerId: raders[0].playerId, playerName: "x", text: "mis" });
    await Promise.all([rejectGuess(narrator.db, g.id, locale), rejectGuess(narrator.db, g.id, locale)]);
    expect(await readRoom(room.id)).toMatchObject({ status: "revealed", team_lives_remaining: 0 });
  });

  it("keeps the first answer visible when the narrator corrects it", async () => {
    const { room, seats } = await newRoom(["Ann", "Bo"], filter());
    await beginCase(seats[0].db, room.id, "start");
    const { room: now, narrator, raders } = await narratorOf(room.id, seats);
    const q = await askQuestion(raders[0].db, { roomId: room.id, puzzleId: now.current_puzzle_id!, playerId: raders[0].playerId, playerName: "x", text: "Is het licht?", round: 0 });
    expect(await answerQuestion(narrator.db, q.id, "no")).toMatchObject({ answer: "no", corrected_from: null });
    expect(await answerQuestion(narrator.db, q.id, "yes")).toMatchObject({ answer: "yes", corrected_from: "no" });
  });

  it("turns someone who knows the case into a co-narrator, for that case only", async () => {
    const { room, seats } = await newRoom(["Ann", "Bo", "Cis"], filter());
    await beginCase(seats[0].db, room.id, "start");
    const { room: now, narrator, raders } = await narratorOf(room.id, seats);
    await declareKnownCase(raders[0].db, room.id, "co");
    expect((await getRoomPuzzle(raders[0].db, room.id, locale))?.solution).toContain("GEHEIM");
    expect((await getRoomPuzzle(raders[1].db, room.id, locale))?.solution).toBeNull();
    await declareKnownCase(raders[1].db, room.id, "skip");
    await beginCase(narrator.db, room.id, "skip", { expectedPuzzleId: now.current_puzzle_id });
    expect((await readRoom(room.id)).current_puzzle_id).not.toBe(now.current_puzzle_id);
    expect((await getRoomPuzzle(raders[0].db, room.id, locale))?.solution).toBeNull();
    const { data: seen } = await admin.from("seen_cases").select("user_id").eq("puzzle_id", now.current_puzzle_id!).in("user_id", seats.map((s) => s.userId));
    expect(seen).toHaveLength(3);
  });

  it("hands over immediately when the narrator or host leaves", async () => {
    const { room, seats } = await newRoom(["Ann", "Bo", "Cis"], filter());
    await beginCase(seats[0].db, room.id, "start", { narratorId: seats[0].playerId });
    await leaveRoom(seats[0].db, seats[0].playerId);
    const now = await readRoom(room.id);
    expect(now.host_id).toBe(seats[1].playerId);
    expect(now.narrator_id).toBe(seats[1].playerId);
    expect((await getRoomPuzzle(seats[1].db, room.id, locale))?.solution).toContain("GEHEIM");
  });

  it("lets a replaced narrator come back as co-narrator", async () => {
    const { room, seats } = await newRoom(["Ann", "Bo", "Cis"], filter());
    await beginCase(seats[0].db, room.id, "start", { narratorId: seats[1].playerId });
    await claimNarrator(seats[0].db, room.id, seats[2].playerId);
    expect((await getRoomPuzzle(seats[1].db, room.id, locale))?.solution).toContain("GEHEIM");
    expect((await getRoomPuzzle(seats[0].db, room.id, locale))?.solution).toBeNull();
  });

  it("lets a latecomer play along straight away", async () => {
    const { room, seats } = await newRoom(["Ann", "Bo"], filter());
    await beginCase(seats[0].db, room.id, "start");
    const late = await newUser();
    expect((await joinRoom(late.db, room.id, "Laat", false, late.userId)).is_spectator).toBe(false);
  });

  it("only ends the evening on purpose, and never steals time", async () => {
    const { room, seats } = await newRoom(["Ann", "Bo"], { ...filter(), roundDurationSeconds: 300 });
    await beginCase(seats[0].db, room.id, "start");
    await finishGame(seats[0].db, room.id);
    expect((await readRoom(room.id)).status).toBe("playing");
    const started = (await readRoom(room.id)).round_started_at;
    await extendRound(seats[0].db, room.id);
    expect((await readRoom(room.id)).round_started_at).toBe(started);
    await admin.from("rooms").update({ round_started_at: new Date(Date.now() - 400_000).toISOString() }).eq("id", room.id);
    await extendRound(seats[0].db, room.id);
    const left = new Date((await readRoom(room.id)).round_started_at!).getTime() + 300_000 - Date.now();
    expect(left).toBeGreaterThan(280_000);
    await resolveCase(seats[0].db, { roomId: room.id, puzzleId: (await readRoom(room.id)).current_puzzle_id!, solved: false, locale });
    await expect(finishGame(seats[1].db, room.id)).rejects.toBeTruthy();
    await finishGame(seats[0].db, room.id);
    expect((await readRoom(room.id)).status).toBe("finished");
  });
});
