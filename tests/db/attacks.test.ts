import { afterAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import * as panel from "@/lib/supabase/admin";
import { deleteMyAccount } from "@/lib/supabase/accountAuth";
import { getPrivateCase, getWeeklyCase, listMyPrivateCases, listWeeklyCases, playWeeklyCase, savePrivateCase } from "@/lib/supabase/cards";
import { reportContent } from "@/lib/supabase/caseFlow";
import { callRpc } from "@/lib/supabase/rpc";
import type { AnyCase } from "@/lib/content/schema";
import { admin, enabled, newAccount, newUser, removeTestCases, type Client } from "./helpers";

afterAll(removeTestCases);

// Each of these worked at some point. They go straight to the API, as someone
// with bad intentions would.

const mine = { id: null, locale: "nl", title: "Oom Ben", scenario: "Een koffer.", solution: "IJS-GEHEIM", facts: ["Er zat ijs in"], hints: ["Warm"] };
const file = (path: string) => JSON.parse(readFileSync(`content/cases/${path}`, "utf8")) as AnyCase[];
const copyOf = (path: string) => ({ ...file(path)[0], kind: "classic", slug: `test-${crypto.randomUUID().slice(0, 12)}`, legacyTitle: undefined }) as unknown as panel.CaseData;
const theme = async () => (await admin.from("themes").select("id").limit(1).single()).data!.id;
async function claimPack(db: Client, userId: string, slug: string) {
  return db.from("story_packs").insert({ slug, theme_id: await theme(), is_community: true, created_by: userId, is_published: true } as never).select().single();
}
async function newAdmin() {
  const account = await newAccount();
  await admin.from("admins").insert({ id: account.userId });
  return account;
}

describe.skipIf(!enabled)("someone with bad intentions", () => {
  it("can't sit on the place where another player's own cases go", async () => {
    const attacker = await newUser();
    const victim = await newUser();
    const { data: pack } = await claimPack(attacker.db, attacker.userId, `private-${victim.userId}`);
    expect(pack!.slug).toBe(`pack-private-${victim.userId}`);
    const renamed = await attacker.db.from("story_packs").update({ slug: `private-${victim.userId}` } as never).eq("id", pack!.id).select().single();
    expect(renamed.data?.slug).not.toBe(`private-${victim.userId}`);

    const saved = await savePrivateCase(victim.db, mine);
    const { data: row } = await admin.from("puzzles").select("pack_id").eq("id", saved.id).single();
    expect(row!.pack_id).not.toBe(pack!.id);
    await attacker.db.from("story_packs").delete().eq("id", pack!.id);
    await deleteMyAccount(attacker.db, null);
    expect(await listMyPrivateCases(victim.db)).toHaveLength(1);
  });

  it("can't publish the pack with their own cases, and so expose secret links", async () => {
    const { db, userId } = await newUser();
    await savePrivateCase(db, mine);
    await db.from("story_packs").update({ slug: "gewoon-een-pack", is_published: true } as never).eq("slug", `private-${userId}`);
    const { data } = await admin.from("story_packs").select("slug,is_published").eq("created_by", userId).single();
    expect(data).toEqual({ slug: `private-${userId}`, is_published: false });
  });

  it("can't own the pack official cases are put in", async () => {
    const attacker = await newUser();
    const { data: pack } = await claimPack(attacker.db, attacker.userId, "official-horror");
    expect(pack!.slug).toBe("pack-official-horror");
    await attacker.db.from("story_packs").delete().eq("id", pack!.id);
    // Even a pack that got the address some other way is left alone.
    const old = await admin.from("story_packs").insert({ slug: `official-${crypto.randomUUID()}`, theme_id: await theme(), is_community: true, created_by: attacker.userId }).select().single();
    const boss = await newAdmin();
    const data = copyOf("classic/a-1.json");
    const draft = await panel.saveDraft(boss.db, { data, draftId: null, puzzleId: null, version: null, note: "" });
    const id = await panel.publishDraft(boss.db, draft.id, draft.version);
    const { data: made } = await admin.from("puzzles").select("story_packs(slug,created_by,is_community)").eq("id", id).single();
    expect(made!.story_packs).toMatchObject({ created_by: null, is_community: false });
    expect((made!.story_packs as unknown as { slug: string }).slug).toMatch(/^official-/);
    await admin.from("story_packs").delete().eq("id", old.data!.id);
  });

  it("can still call a pack 'Private Eye' and publish it", async () => {
    const { db, userId } = await newUser();
    const { data } = await claimPack(db, userId, `private-eye-${crypto.randomUUID().slice(0, 8)}`);
    expect(data).toMatchObject({ is_published: true });
    expect(data!.slug).toMatch(/^private-eye-/);
  });

  it("can't take something offline with a handful of fresh sessions, and not at all once an admin approved it", async () => {
    const maker = await newUser();
    const saved = await savePrivateCase(maker.db, mine);
    const target = { kind: "case" as const, target: saved.token! };
    for (let i = 0; i < 4; i++) await reportContent((await newUser()).db, target, "offensive", "");
    expect((await getPrivateCase(maker.db, saved.token!))!.suspended).toBe(false);
    const boss = await newAdmin();
    await panel.resolveReport(boss.db, { kind: "case", targetId: saved.id } as never, "dismiss");
    for (let i = 0; i < 3; i++) await reportContent((await newAccount()).db, target, "offensive", "");
    expect((await getPrivateCase(maker.db, saved.token!))!.suspended).toBe(false);
  });

  it("doesn't read solutions with an anonymous session in the admins table", async () => {
    const impostor = await newUser();
    await admin.from("admins").insert({ id: impostor.userId });
    expect((await impostor.db.from("puzzle_translations").select("solution").limit(5)).data).toEqual([]);
  });

  it("can't solve the weekly case by leaving parts empty", async () => {
    const { db } = await newUser();
    const c = await getWeeklyCase(db, null, "nl");
    const slug = c!.slug;
    for (const q of c!.questions.slice(0, 5)) await playWeeklyCase(db, slug, "ask", [q.position], "nl");
    const right = (await admin.from("theory_questions").select("correct,puzzles!inner(slug)").eq("puzzles.slug", slug).eq("locale", "nl").eq("position", 0).single()).data!.correct;
    const after = await callRpc<{ progress: { solved: boolean; attempts: number } }>(db, "play_weekly_case", { slug_input: slug, action_input: "solve", value_input: [right, 0, null, null, null, null], locale_input: "nl" });
    expect(after.progress).toMatchObject({ solved: false, attempts: 0 });
  });
});

describe.skipIf(!enabled)("two admins, and taking things offline", () => {
  it("doesn't overwrite what someone else just published or changed", async () => {
    const a = await newAdmin();
    const b = await newAdmin();
    const draft = await panel.saveDraft(a.db, { data: copyOf("classic/a-1.json"), draftId: null, puzzleId: null, version: null, note: "" });
    const seen = { data: copyOf("classic/a-1.json"), draftId: draft.id, puzzleId: null, version: draft.version, note: "" };
    const changed = await panel.saveDraft(b.db, seen);
    await expect(panel.discardDraft(a.db, draft.id, draft.version)).rejects.toMatchObject({ code: "AD409" });
    await panel.publishDraft(b.db, changed.id, changed.version);
    await expect(panel.saveDraft(a.db, seen)).rejects.toMatchObject({ code: "AD409" });
  });

  it("really hides a weekly case that was removed after a report", async () => {
    const boss = await newAdmin();
    const { db } = await newUser();
    const c = (await getWeeklyCase(db, null, "nl"))!;
    const { data: row } = await admin.from("puzzles").select("id,panel_edited_at").eq("slug", c.slug).single();
    await panel.resolveReport(boss.db, { kind: "case", targetId: row!.id } as never, "remove");
    try {
      expect(await getWeeklyCase(db, c.slug, "nl")).toBeNull();
      expect((await listWeeklyCases(db, "nl")).map((x) => x.slug)).not.toContain(c.slug);
    } finally {
      await panel.resolveReport(boss.db, { kind: "case", targetId: row!.id } as never, "dismiss");
    }
    // Handling a report isn't editing: new versions from the files still load.
    expect((await admin.from("puzzles").select("panel_edited_at").eq("id", row!.id).single()).data).toEqual({ panel_edited_at: row!.panel_edited_at });
  });
});

describe.skipIf(!enabled)("moving to an account", () => {
  it("keeps whichever weekly progress got furthest", async () => {
    const phone = await newUser();
    const account = await newAccount();
    const c = (await getWeeklyCase(phone.db, null, "nl"))!;
    for (const q of c.questions.slice(0, 5)) await playWeeklyCase(account.db, c.slug, "ask", [q.position], "nl");
    await playWeeklyCase(phone.db, c.slug, "ask", [c.questions[0].position], "nl");
    const ticket = await callRpc<string>(phone.db, "start_handover");
    await callRpc(account.db, "finish_handover", { secret_input: ticket });
    expect((await getWeeklyCase(account.db, c.slug, "nl"))!.progress.asked).toHaveLength(5);
  });
});
