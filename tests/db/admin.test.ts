import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import * as panel from "@/lib/supabase/admin";
import { deleteMyAccount } from "@/lib/supabase/accountAuth";
import { getCaseCard, getPrivateCase, getWeeklyCase, listMyPrivateCases, openCaseCard, savePrivateCase } from "@/lib/supabase/cards";
import { beginCase, queueCase, reportContent } from "@/lib/supabase/caseFlow";
import { askQuestion } from "@/lib/supabase/questions";
import { callRpc } from "@/lib/supabase/rpc";
import type { AnyCase } from "@/lib/content/schema";
import { admin, enabled, newRoom, newUser, readRoom, url, type Client, removeTestCases } from "./helpers";

afterAll(removeTestCases);

const file = (path: string) => JSON.parse(readFileSync(`content/cases/${path}`, "utf8")) as AnyCase[];
const fresh = (path: string, kind: AnyCase["kind"]) => ({ ...file(path)[0], kind, slug: `test-${crypto.randomUUID().slice(0, 12)}`, legacyTitle: undefined }) as unknown as panel.CaseData;
const input = { id: null, locale: "nl", title: "Oom Ben", scenario: "Een koffer.", solution: "IJS-GEHEIM", facts: ["Er zat ijs in"], hints: ["Warm"] };
/** Any future Monday nobody else in these tests picked. */
const someMonday = () => {
  const day = new Date(Date.UTC(2090, 0, 2) + Math.floor(Math.random() * 3000) * 7 * 864e5);
  return day.toISOString().slice(0, 10);
};

/** A real account: created with an email and signed in, not an anonymous session. */
async function newAccount(): Promise<{ db: Client; userId: string; email: string }> {
  const email = `t-${crypto.randomUUID()}@example.com`;
  const made = await admin.auth.admin.createUser({ email, password: "voor-de-test-123", email_confirm: true });
  if (made.error) throw made.error;
  const { createClient } = await import("@supabase/supabase-js");
  const db = createClient(url, process.env.TEST_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } }) as unknown as Client;
  const { error } = await db.auth.signInWithPassword({ email, password: "voor-de-test-123" });
  if (error) throw error;
  return { db, userId: made.data.user!.id, email };
}
async function newAdmin() {
  const account = await newAccount();
  await admin.from("admins").insert({ id: account.userId });
  return account;
}

describe.skipIf(!enabled)("the admin panel", () => {
  let boss: Awaited<ReturnType<typeof newAdmin>>;
  beforeAll(async () => {
    boss = await newAdmin();
  });

  it("is closed to everyone else, also to an anonymous session in the admins table", async () => {
    const visitor = await newUser();
    const player = await newAccount();
    const impostor = await newUser();
    await admin.from("admins").insert({ id: impostor.userId });
    for (const { db } of [visitor, player, impostor]) {
      expect(await panel.isAdmin(db)).toBe(false);
      await expect(panel.getOverview(db)).rejects.toMatchObject({ code: "AD403" });
      await expect(panel.listCases(db, { kind: null, state: null, search: "", offset: 0 })).rejects.toBeTruthy();
      await expect(panel.getPlan(db)).rejects.toBeTruthy();
      await expect(panel.listReports(db, true)).rejects.toBeTruthy();
      await expect(panel.saveDraft(db, { data: { kind: "classic" }, draftId: null, puzzleId: null, version: null, note: "" })).rejects.toBeTruthy();
      await expect(callRpc(db, "read_case", { c: crypto.randomUUID() })).rejects.toMatchObject({ code: "42501" });
      await expect(callRpc(db, "import_case", { data: {} })).rejects.toMatchObject({ code: "42501" });
      for (const table of ["case_drafts", "case_versions", "admin_log", "reports", "account_handovers"]) {
        expect((await (db as unknown as typeof admin).from(table).select("*")).data ?? []).toEqual([]);
      }
    }
    expect(await panel.isAdmin(boss.db)).toBe(true);
  });

  it("keeps a draft away from players until it's published, and keeps the old version", async () => {
    const data = fresh("classic/a-1.json", "classic");
    data.open = true;
    const draft = await panel.saveDraft(boss.db, { data, draftId: null, puzzleId: null, version: null, note: "eerste poging" });
    expect(await getCaseCard(boss.db, data.slug!, "nl")).toBeNull();
    const id = await panel.publishDraft(boss.db, draft.id, draft.version);
    const card = await getCaseCard((await newUser()).db, data.slug!, "nl");
    expect(card).toMatchObject({ slug: data.slug });

    const file1 = (await panel.getCaseFile(boss.db, { puzzleId: id }))!;
    expect(file1.draft).toBeNull();
    const nl = file1.live!.nl as { title: string; facts: unknown[]; hints: unknown[] };
    expect(nl.facts).toEqual((data.nl as typeof nl).facts); // round trip: nothing lost or reordered
    expect(nl.hints).toEqual((data.nl as typeof nl).hints);

    const changed = { ...file1.live!, nl: { ...nl, title: "Nieuwe titel" } } as panel.CaseData;
    const second = await panel.saveDraft(boss.db, { data: changed, draftId: null, puzzleId: id, version: null, note: "" });
    expect((await getCaseCard(boss.db, data.slug!, "nl"))!.title).toBe(card!.title);
    await panel.publishDraft(boss.db, second.id, second.version);
    expect((await getCaseCard(boss.db, data.slug!, "nl"))!.title).toBe("Nieuwe titel");
    const versions = (await panel.getCaseFile(boss.db, { puzzleId: id }))!.versions;
    expect((versions[0].data.nl as typeof nl).title).toBe(card!.title);

    await panel.setCaseState(boss.db, id, "offline");
    expect(await getCaseCard(boss.db, data.slug!, "nl")).toBeNull();
    await panel.setCaseState(boss.db, id, "online");
    expect(await getCaseCard(boss.db, data.slug!, "nl")).toBeTruthy();
  });

  it("won't publish something broken, or overwrite a colleague's work", async () => {
    const data = fresh("classic/a-1.json", "classic");
    (data.nl as { facts: unknown[] }).facts = [];
    const draft = await panel.saveDraft(boss.db, { data, draftId: null, puzzleId: null, version: null, note: "" });
    await expect(panel.publishDraft(boss.db, draft.id, draft.version)).rejects.toMatchObject({ code: "PC002" });
    const colleague = await newAdmin();
    await panel.saveDraft(colleague.db, { data, draftId: draft.id, puzzleId: null, version: draft.version, note: "van mij" });
    await expect(panel.saveDraft(boss.db, { data, draftId: draft.id, puzzleId: null, version: draft.version, note: "" })).rejects.toMatchObject({ code: "AD409" });
  });

  it("leaves panel work alone when the case files are loaded again", async () => {
    const data = fresh("classic/a-1.json", "classic");
    const draft = await panel.saveDraft(boss.db, { data, draftId: null, puzzleId: null, version: null, note: "" });
    const id = await panel.publishDraft(boss.db, draft.id, draft.version);
    const again = await admin.rpc("import_case", { data: { ...data, difficulty: "hard" } });
    expect(again.data).toContain("overgeslagen");
    await admin.rpc("retire_missing_cases", { slugs: file("classic/a-1.json").map((c) => c.slug) });
    expect((await panel.getCaseFile(boss.db, { puzzleId: id }))!.state).toBe("live");
  });

  it("plans weekly cases on free Mondays only", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const data = fresh("weekly/z-1.json", "weekly");
      const draft = await panel.saveDraft(boss.db, { data, draftId: null, puzzleId: null, version: null, note: "" });
      ids.push(await panel.publishDraft(boss.db, draft.id, draft.version));
    }
    const slug = (await panel.getCaseFile(boss.db, { puzzleId: ids[0] }))!.live!.slug!;
    expect((await panel.getCaseFile(boss.db, { puzzleId: ids[0] }))!.state).toBe("unplanned");
    expect(await getWeeklyCase(boss.db, slug, "nl")).toBeNull();
    const day = someMonday();
    await panel.schedule(boss.db, ids[0], day);
    expect((await panel.getPlan(boss.db)).find((row) => row.puzzleId === ids[0])).toMatchObject({ day, state: "planned" });
    await expect(panel.schedule(boss.db, ids[1], day)).rejects.toMatchObject({ code: "PC002" });
    await expect(panel.schedule(boss.db, ids[1], "2090-01-03")).rejects.toMatchObject({ code: "PC002" });
    await panel.schedule(boss.db, ids[0], null);
    expect((await panel.getCaseFile(boss.db, { puzzleId: ids[0] }))!.state).toBe("unplanned");
  });

  it("only calls a case playtested after three recorded groups, and takes it back", async () => {
    const data = fresh("classic/a-1.json", "classic");
    const draft = await panel.saveDraft(boss.db, { data, draftId: null, puzzleId: null, version: null, note: "" });
    const id = await panel.publishDraft(boss.db, draft.id, draft.version);
    const status = async () => (await panel.getCaseFile(boss.db, { puzzleId: id }))!.reviewStatus;
    for (const group of ["a", "b", "c"]) {
      expect(await status()).toBe("edited");
      await panel.addPlaytest(boss.db, id, { group, players: 4, solved: true, minutes: 12, fair: true, notes: null });
    }
    expect(await status()).toBe("playtested");
    await panel.removePlaytest(boss.db, (await panel.getCaseFile(boss.db, { puzzleId: id }))!.playtests[0].id);
    expect(await status()).toBe("edited");
  });

  it("handles reports: chat and names keep their words, a cleared case comes back and stays", async () => {
    const { room, seats } = await newRoom(["Ann", "Bo"]);
    const chat = await admin.from("chat_messages").insert({ room_id: room.id, player_id: seats[1].playerId, player_name: "Bo", text: "nare tekst" }).select().single();
    await reportContent(seats[0].db, { kind: "chat", target: chat.data!.id }, "offensive", "gemeen");
    await reportContent(seats[0].db, { kind: "player", target: seats[1].playerId }, "offensive", "");
    // Someone outside the room can't report (or probe) what's said in it.
    await reportContent((await newUser()).db, { kind: "chat", target: chat.data!.id }, "offensive", "");
    await admin.from("rooms").delete().eq("id", room.id);
    const find = async (id: string, open = true) => {
      for (let offset = 0; ; offset += 30) {
        const page = await panel.listReports(boss.db, open, offset);
        const hit = page.items.find((r) => r.targetId === id);
        if (hit || page.items.length === 0) return hit;
      }
    };
    expect(await find(chat.data!.id)).toMatchObject({ kind: "chat", count: 1, snapshot: { name: "Bo", text: "nare tekst" } });
    await panel.resolveReport(boss.db, { kind: "chat", targetId: chat.data!.id }, "fixed");
    expect(await find(chat.data!.id)).toBeUndefined();
    expect(await find(chat.data!.id, false)).toMatchObject({ resolution: "fixed" });

    const maker = await newUser();
    const mine = await savePrivateCase(maker.db, input);
    const harmful = async () => { for (let i = 0; i < 3; i++) await reportContent((await newUser()).db, { kind: "case", target: mine.token! }, "offensive", ""); };
    await harmful();
    const reader = await newUser();
    expect(await getPrivateCase(reader.db, mine.token!)).toBeNull();
    await panel.resolveReport(boss.db, { kind: "case", targetId: mine.id }, "dismiss");
    expect(await getPrivateCase(reader.db, mine.token!)).toBeTruthy();
    await reportContent(reader.db, { kind: "case", target: mine.token! }, "offensive", "");
    expect(await getPrivateCase((await newUser()).db, mine.token!)).toBeTruthy(); // one new report isn't three
    await panel.resolveReport(boss.db, { kind: "case", targetId: mine.id }, "remove");
    expect(await getPrivateCase((await newUser()).db, mine.token!)).toBeNull();
  });
});

describe.skipIf(!enabled)("accounts", () => {
  it("move along everything an anonymous visitor had", async () => {
    const before = await newUser();
    const mine = await savePrivateCase(before.db, input);
    const card = await admin.from("puzzles").select("slug").eq("is_open", true).is("retired_at", null).not("slug", "is", null).limit(1).single();
    await openCaseCard(before.db, card.data!.slug, "nl");
    const { room, seats } = await newRoom(["Ann"], {}, [before]);
    const ticket = await callRpc<string>(before.db, "start_handover");

    const account = await newAccount();
    expect(await callRpc(account.db, "finish_handover", { secret_input: "verzonnen" })).toBe(false);
    expect(await callRpc(account.db, "finish_handover", { secret_input: ticket })).toBe(true);
    expect((await listMyPrivateCases(account.db)).map((c) => c.id)).toEqual([mine.id]);
    expect((await admin.from("seen_cases").select("user_id").eq("user_id", account.userId)).data).toHaveLength(1);
    const seat = await admin.from("players").select("user_id").eq("id", seats[0].playerId).single();
    expect(seat.data!.user_id).toBe(account.userId);
    await callRpc(account.db, "queue_case", { room_id_input: room.id, slug_input: null, token_input: mine.token }); // still the host
    // The ticket works once, the old user is gone, and a next case lands in the same place.
    expect(await callRpc(account.db, "finish_handover", { secret_input: ticket })).toBe(false);
    expect((await admin.auth.admin.getUserById(before.userId)).data.user).toBeNull();
    await savePrivateCase(account.db, { ...input, title: "Tweede" });
    expect(await listMyPrivateCases(account.db)).toHaveLength(2);

    // A second device that also had things: both sets end up together.
    const phone = await newUser();
    await savePrivateCase(phone.db, { ...input, title: "Derde" });
    await callRpc(account.db, "finish_handover", { secret_input: await callRpc<string>(phone.db, "start_handover") });
    expect(await listMyPrivateCases(account.db)).toHaveLength(3);
  });

  it("can't be used to take someone else's things", async () => {
    const thief = await newUser();
    const victim = await newAccount();
    // An account never gets a ticket, and an anonymous session can't cash one.
    expect(await callRpc(victim.db, "start_handover")).toBeNull();
    const ticket = await callRpc<string>((await newUser()).db, "start_handover");
    await expect(callRpc(thief.db, "finish_handover", { secret_input: ticket })).rejects.toBeTruthy();
  });

  it("can be deleted by their owner, completely, without breaking a running game", async () => {
    const account = await newAccount();
    const mine = await savePrivateCase(account.db, input);
    const other = await savePrivateCase(account.db, { ...input, title: "Niet in gebruik" });
    const { room, seats } = await newRoom(["Ann", "Bo"], {}, [account, await newUser()]);
    await queueCase(account.db, room.id, { token: mine.token! });
    await beginCase(account.db, room.id, "start");
    const playing = await readRoom(room.id);
    expect(playing.current_puzzle_id).toBe(mine.id);
    await askQuestion(seats[1].db, { roomId: room.id, puzzleId: mine.id, playerId: seats[1].playerId, playerName: "Bo", text: "Was het warm?", round: 0 });

    await expect(deleteMyAccount(account.db, "iemand@anders.nl")).rejects.toMatchObject({ code: "AC001" });
    await deleteMyAccount(account.db, ` ${account.email.toUpperCase()} `);

    expect((await admin.auth.admin.getUserById(account.userId)).data.user).toBeNull();
    for (const [table, column] of [["players", "user_id"], ["puzzles", "created_by"], ["story_packs", "created_by"], ["seen_cases", "user_id"], ["profiles", "id"], ["player_stats", "user_id"], ["puzzle_votes", "user_id"], ["weekly_progress", "user_id"], ["reports", "reporter"]]) {
      expect((await admin.from(table).select(column).eq(column, account.userId)).data, table).toEqual([]);
    }
    expect((await admin.from("puzzles").select("id").eq("id", other.id)).data).toEqual([]);
    // Bo can finish: the case is still on the table and Bo now runs the room.
    const after = await readRoom(room.id);
    expect(after.current_puzzle_id).toBe(mine.id);
    expect(after.host_id).toBe(seats[1].playerId);
    expect(await getPrivateCase(seats[1].db, mine.token!)).toBeNull();
  });

  it("without an email are erased just as thoroughly", async () => {
    const visitor = await newUser();
    await savePrivateCase(visitor.db, input);
    await deleteMyAccount(visitor.db, null);
    expect((await admin.from("puzzles").select("id").eq("created_by", visitor.userId)).data).toEqual([]);
  });
});
