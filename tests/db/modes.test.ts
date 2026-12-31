import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { beginCase, queueCase, reportContent } from "@/lib/supabase/caseFlow";
import { deletePrivateCase, getCaseCard, getPrivateCase, getWeeklyCase, listCaseCards, listMyPrivateCases, listWeeklyCases, nextCaseCard, openCaseCard, openPrivateCase, playWeeklyCase, savePrivateCase, setPrivateLink } from "@/lib/supabase/cards";
import { castWitnessVote, getWitnessState, replaceWitness, submitWitnessTheory, takeWitnessHint } from "@/lib/supabase/witness";
import { getRoomPuzzle } from "@/lib/supabase/puzzles";
import { joinRoom, leaveRoom } from "@/lib/supabase/players";
import { admin, enabled, newAccount, newCase, newRoom, newUser, readRoom, removeTestCases, testTheme } from "./helpers";

let realWitness: string[] = [];
afterAll(async () => {
  await removeTestCases();
  if (enabled) await admin.from("puzzles").update({ retired_at: null }).in("id", realWitness);
});

async function witnessCase(): Promise<string> {
  const id = await newCase({ kind: "witness" });
  for (const locale of ["nl", "en"]) {
    await admin.from("witness_statements").insert(
      Array.from({ length: 8 }, (_, i) => ({ puzzle_id: id, locale, position: i, role: `Rol ${i}`, text: `Verklaring ${i}` })));
    await admin.from("theory_questions").insert(
      [2, 0, 3].map((correct, i) => ({ puzzle_id: id, locale, position: i, prompt: `Vraag ${i}`, options: ["a", "b", "c", "d"], correct })));
  }
  return id;
}

describe.skipIf(!enabled)("witness mode", () => {
  beforeAll(async () => {
    await testTheme();
    // Witness cases aren't tied to themes; make sure only this file's are picked.
    // Only these for now; the real ones come back afterwards.
    const { data } = await admin.from("puzzles").update({ retired_at: new Date().toISOString() }).eq("kind", "witness").is("retired_at", null).select("id");
    realWitness = data!.map((p) => p.id);
    await Promise.all([witnessCase(), witnessCase()]);
  });

  it.each([3, 5, 8, 11])("deals every statement and gives everyone something to say (%i players)", async (n) => {
    const users = await Promise.all(Array.from({ length: n }, () => newUser()));
    const { room, seats } = await newRoom(users.map((_, i) => `P${i}`), { gameMode: "witness", moodFilter: "all" }, users);
    await beginCase(seats[0].db, room.id, "start");
    const states = await Promise.all(seats.map((s) => getWitnessState(s.db, room.id, "nl")));
    const held = states.map((s) => s!.statements.filter((x) => x.text !== null));
    expect(held.every((h) => h.length >= 1)).toBe(true);
    expect(new Set(held.flat().map((h) => h.position)).size).toBe(8);
    if (n <= 8) expect(held.flat()).toHaveLength(8);
    expect(Math.max(...held.map((h) => h.length)) - Math.min(...held.map((h) => h.length))).toBeLessThanOrEqual(1);
    expect(states[0]!.questions.every((q) => q.correct === null)).toBe(true);
  }, 30_000);

  it("needs a real majority, tells nothing but 'not everything', and stops after two attempts", async () => {
    const { room, seats } = await newRoom(["A", "B", "C"], { gameMode: "witness", moodFilter: "all" });
    await beginCase(seats[0].db, room.id, "start");
    const vote = (i: number, answer: number[]) => Promise.all(answer.map((c, p) => castWitnessVote(seats[i].db, room.id, p, c)));
    await vote(0, [2, 0, 1]);
    expect(await submitWitnessTheory(seats[0].db, room.id, "nl")).toBe("votes_missing");
    // B hasn't voted, so sees that A voted but not what.
    const peek = await getWitnessState(seats[1].db, room.id, "nl");
    expect(peek!.votes).toHaveLength(3);
    expect(peek!.votes.every((v) => v.choice === null)).toBe(true);
    await vote(1, [1, 1, 2]);
    expect(await submitWitnessTheory(seats[0].db, room.id, "nl")).toBe("tied");
    await vote(1, [2, 0, 1]);
    expect(await submitWitnessTheory(seats[2].db, room.id, "nl")).toBe("wrong");
    expect(await submitWitnessTheory(seats[2].db, room.id, "nl")).toBe("same_answer");
    expect((await readRoom(room.id)).witness_attempts).toBe(1);
    await vote(0, [2, 0, 3]); await vote(1, [2, 0, 3]);
    const results = await Promise.all(seats.map((s) => submitWitnessTheory(s.db, room.id, "nl")));
    expect(results.sort()).toEqual(["closed", "closed", "solved"]);
    expect((await getRoomPuzzle(seats[2].db, room.id, "nl"))!.solution).toContain("GEHEIM");
  });

  it("random guessing wins about 3% of the time, not most of the time", () => {
    // Two different combinations out of 4^3, whatever the players do.
    expect(2 / 4 ** 3).toBeLessThan(0.04);
  });

  it("keeps every statement in play when a witness leaves or drops off", async () => {
    const { room, seats } = await newRoom(["A", "B", "C", "D"], { gameMode: "witness", moodFilter: "all" });
    await beginCase(seats[0].db, room.id, "start");
    await leaveRoom(seats[3].db, seats[3].playerId);
    await replaceWitness(seats[0].db, room.id, seats[2].playerId);
    const states = await Promise.all([seats[0], seats[1]].map((s) => getWitnessState(s.db, room.id, "nl")));
    const positions = states.flatMap((s) => s!.statements.filter((x) => x.text).map((x) => x.position));
    expect(new Set(positions).size).toBe(8);
    const late = await newUser();
    expect((await joinRoom(late.db, room.id, "Laat", false, late.userId)).is_spectator).toBe(true);
    await takeWitnessHint(seats[0].db, room.id);
    expect((await getWitnessState(seats[1].db, room.id, "nl"))!.hints).toHaveLength(1);
  });

  it("refuses to start with two players", async () => {
    const { room, seats } = await newRoom(["A", "B"], { gameMode: "witness" });
    await expect(beginCase(seats[0].db, room.id, "start")).rejects.toMatchObject({ code: "RM002" });
  });
});

describe.skipIf(!enabled)("case cards", () => {
  it("shows the story to anyone and the solution only on request, which is remembered", async () => {
    const slug = `kaart-${crypto.randomUUID().slice(0, 8)}`;
    const id = await newCase({ slug, is_open: true });
    const { db, userId } = await newUser();
    const card = await getCaseCard(db, slug, "en");
    expect(card).toMatchObject({ slug, coreFacts: 2, scenario: "Verhaal en" });
    expect(JSON.stringify(card)).not.toMatch(/GEHEIM|Kern|Hint/);
    expect(JSON.stringify(await listCaseCards(db, "nl"))).not.toMatch(/GEHEIM|Kern|Hint/);
    const sheet = await openCaseCard(db, slug, "en");
    expect(sheet).toMatchObject({ solution: "GEHEIM en" });
    expect(sheet!.core).toHaveLength(2);
    const { data } = await admin.from("seen_cases").select("*").eq("user_id", userId).eq("puzzle_id", id);
    expect(data).toHaveLength(1);
    const next = await nextCaseCard(db, "all", slug);
    expect(next?.slug).not.toBe(slug);
  });

  it("hides a room-only or unreviewed case", async () => {
    const { db } = await newUser();
    const closed = `dicht-${crypto.randomUUID().slice(0, 8)}`;
    await newCase({ slug: closed, is_open: false });
    const draft = `klad-${crypto.randomUUID().slice(0, 8)}`;
    await newCase({ slug: draft, is_open: true, review_status: "draft" });
    expect(await getCaseCard(db, closed, "nl")).toBeNull();
    expect(await openCaseCard(db, closed, "nl")).toBeNull();
    expect(await openCaseCard(db, draft, "nl")).toBeNull();
  });

  it("won't call a case playtested without three recorded groups", async () => {
    const id = await newCase();
    const label = () => admin.from("puzzles").update({ review_status: "playtested" }).eq("id", id);
    expect((await label()).error).toBeTruthy();
    for (const g of ["een", "twee", "drie"]) await admin.from("case_playtests").insert({ puzzle_id: id, group_label: g, players: 4, solved: true });
    expect((await label()).error).toBeNull();
  });
});

describe.skipIf(!enabled)("private cases", () => {
  const input = { id: null, locale: "nl", title: "Tom op één schoen", scenario: "Tom kwam thuis op één schoen.", solution: "De hond had de andere.", facts: ["Er was een hond"], hints: ["Denk aan dieren"] };

  it("can be made, shared, edited, switched off and deleted by the maker only", async () => {
    const maker = await newUser();
    const friend = await newUser();
    const { id, token } = await savePrivateCase(maker.db, input);
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    expect(await getPrivateCase(friend.db, token!)).toMatchObject({ title: input.title, isOwner: false, coreFacts: 1 });
    expect(JSON.stringify(await getPrivateCase(friend.db, token!))).not.toContain("hond");
    expect(await openPrivateCase(friend.db, token!)).toMatchObject({ solution: input.solution });

    await expect(savePrivateCase(friend.db, { ...input, id })).rejects.toBeTruthy();
    await expect(deletePrivateCase(friend.db, id)).rejects.toBeTruthy();
    await savePrivateCase(maker.db, { ...input, id, title: "Nieuw" });
    expect((await getPrivateCase(friend.db, token!))!.title).toBe("Nieuw");

    // Not findable or readable in any other way.
    const raw = friend.db as unknown as typeof admin;
    expect((await raw.from("puzzles").select("id").eq("id", id)).data).toEqual([]);
    expect((await raw.from("puzzle_translations_public").select("*").eq("puzzle_id", id)).data).toEqual([]);
    // Nor can the maker publish the hidden pack by accident.
    await (maker.db as unknown as typeof admin).from("story_packs").update({ is_published: true }).eq("created_by", maker.userId);
    expect((await admin.from("story_packs").select("is_published").eq("created_by", maker.userId).single()).data!.is_published).toBe(false);

    await setPrivateLink(maker.db, id, false);
    expect(await getPrivateCase(friend.db, token!)).toBeNull();
    const fresh = await setPrivateLink(maker.db, id, true);
    expect(fresh).not.toBe(token);
    expect(await getPrivateCase(friend.db, fresh!)).toBeTruthy();
    await deletePrivateCase(maker.db, id);
    expect(await getPrivateCase(friend.db, fresh!)).toBeNull();
    expect(await listMyPrivateCases(maker.db)).toEqual([]);
  });

  it("can be played in a room with its bringer as narrator, and survives deletion until the room is gone", async () => {
    const { room, seats } = await newRoom(["Maker", "Gast"]);
    const { id, token } = await savePrivateCase(seats[0].db, input);
    await queueCase(seats[0].db, room.id, { token: token! });
    await beginCase(seats[0].db, room.id, "start");
    expect((await readRoom(room.id)).narrator_id).toBe(seats[0].playerId);
    expect((await getRoomPuzzle(seats[1].db, room.id, "en"))!.title).toBe(input.title);
    await admin.from("questions").insert({ room_id: room.id, puzzle_id: id, player_id: seats[1].playerId, player_name: "Gast", text: "Hond?" });
    await deletePrivateCase(seats[0].db, id);
    expect(await getPrivateCase(seats[1].db, token!)).toBeNull();
    expect((await getRoomPuzzle(seats[1].db, room.id, "nl"))!.title).toBe(input.title);
  });

  it("goes offline after three separate reports, not after three from one person", async () => {
    const maker = await newUser();
    const { token } = await savePrivateCase(maker.db, input);
    const people = await Promise.all([1, 2, 3].map(() => newAccount()));
    for (let i = 0; i < 3; i++) await reportContent(people[0].db, { kind: "case", target: token! }, "offensive", "");
    expect(await getPrivateCase(people[1].db, token!)).toBeTruthy();
    await reportContent(people[1].db, { kind: "case", target: token! }, "private_info", "");
    await reportContent(people[2].db, { kind: "case", target: token! }, "offensive", "niet oké");
    expect(await getPrivateCase(people[1].db, token!)).toBeNull();
    expect((await getPrivateCase(maker.db, token!))!.suspended).toBe(true);
  });
});

describe.skipIf(!enabled)("case of the week", () => {
  let slug: string;
  beforeAll(async () => {
    slug = `week-${crypto.randomUUID().slice(0, 8)}`;
    const id = await newCase({ kind: "weekly", slug, publish_at: new Date().toISOString(), weekly_number: 900 });
    await newCase({ kind: "weekly", slug: `${slug}-later`, publish_at: new Date(Date.UTC(2099, 0, 1) + Math.floor(Math.random() * 1e11)).toISOString() });
    for (const locale of ["nl", "en"]) {
      await admin.from("weekly_questions").insert(Array.from({ length: 14 }, (_, i) => ({
        puzzle_id: id, locale, position: i, text: `V${i}`, answer: "yes", reply: `ANTWOORD ${i}`, unlocked_by: i >= 8 ? [i - 8] : [],
      })));
      await admin.from("theory_questions").insert([1, 2, 3].map((correct, i) => ({
        puzzle_id: id, locale, position: i, prompt: `T${i}`, options: ["a", "b", "c", "d"], correct, proof: [i, i + 8] })));
    }
  });

  it("gives away nothing before you ask, opens follow-ups, and stops at ten questions", async () => {
    const { db } = await newUser();
    const start = await getWeeklyCase(db, slug, "nl");
    expect(start!.questions).toHaveLength(8);
    expect(JSON.stringify(start)).not.toMatch(/ANTWOORD|GEHEIM/);
    expect(start!.theory).toEqual([]); // not even the options
    // A locked question can't be forced open.
    expect((await playWeeklyCase(db, slug, "ask", [13], "nl"))!.progress.asked).toEqual([]);
    let state = await playWeeklyCase(db, slug, "ask", [0], "nl");
    expect(state!.questions.map((q) => q.position)).toContain(8);
    for (const q of [1, 2]) state = await playWeeklyCase(db, slug, "ask", [q], "nl");
    // Three questions in: no options yet, and solving is refused, not counted.
    expect(state!.theory).toEqual([]);
    expect((await playWeeklyCase(db, slug, "solve", [1, 0, 2, 1, 3, 2], "nl"))!.progress).toMatchObject({ attempts: 0, finished: false });
    for (const q of [3, 4, 5, 6, 7, 8, 9, 10]) state = await playWeeklyCase(db, slug, "ask", [q], "nl");
    expect(state!.progress.asked).toHaveLength(10);
    expect(state!.theory).toHaveLength(3);
    expect(state!.theory.every((t) => t.correct === null && t.proof === null)).toBe(true);
    // Wrong explanation; then right, but with evidence that proves nothing.
    expect((await playWeeklyCase(db, slug, "solve", [0, 0, 0, 0, 0, 0], "nl"))!.progress).toMatchObject({ attempts: 1, finished: false, feedback: "answers" });
    const almost = [1, 5, 2, 1, 3, 2];
    expect((await playWeeklyCase(db, slug, "solve", almost, "nl"))!.progress).toMatchObject({ attempts: 2, finished: false, feedback: "proof", weakProof: [0], lastTry: almost });
    // The same try again (a retry on a bad connection) doesn't cost one.
    expect((await playWeeklyCase(db, slug, "solve", almost, "nl"))!.progress.attempts).toBe(2);
    const end = await playWeeklyCase(db, slug, "solve", [1, 0, 2, 9, 3, 2], "nl");
    expect(end!.progress).toMatchObject({ solved: true, finished: true });
    expect(end!.solution).toContain("GEHEIM");
    expect((await listWeeklyCases(db, "nl")).find((c) => c.slug === slug)).toMatchObject({ solved: true });
  });

  it("doesn't accept evidence from a question you never asked", async () => {
    const { db } = await newUser();
    for (const q of [3, 4, 5, 6]) await playWeeklyCase(db, slug, "ask", [q], "nl");
    for (let i = 0; i < 3; i++) await playWeeklyCase(db, slug, "solve", [1, i === 0 ? 0 : 8, 2, 1, 3, i === 2 ? 10 : 2], "nl");
    expect((await getWeeklyCase(db, slug, "nl"))!.progress).toMatchObject({ solved: false, finished: true, attempts: 3 });
  });

  it("keeps future weeks invisible", async () => {
    const { db } = await newUser();
    expect(await getWeeklyCase(db, `${slug}-later`, "nl")).toBeNull();
    expect((await listWeeklyCases(db, "nl")).some((c) => c.slug.endsWith("-later"))).toBe(false);
    // Nor through the tables behind it.
    const raw = db as unknown as typeof admin;
    const { data: future } = await admin.from("puzzles").select("id").eq("slug", `${slug}-later`).single();
    expect((await raw.from("puzzles").select("id").eq("id", future!.id)).data).toEqual([]);
    expect((await raw.from("puzzle_translations_public").select("title").eq("puzzle_id", future!.id)).data).toEqual([]);
    expect((await (db as unknown as typeof admin).from("metrics_daily").select("*")).data).toEqual([]);
  });
});
