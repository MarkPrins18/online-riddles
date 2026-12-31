import type { AnyCase } from "@/lib/content/schema";
import type { ReportReason } from "@/types/case";
import { callRpc, type Client } from "./rpc";

// Everything the admin panel can do. Every function checks in the database
// whether the caller is an admin; hiding a button is never the protection.

export type CaseKind = AnyCase["kind"];
export type CaseState = "live" | "planned" | "unplanned" | "offline" | "suspended" | "new";
/** A case while it's being written: anything may still be missing. */
export type CaseData = Record<string, unknown> & { kind: CaseKind; slug?: string };

export type Overview = {
  openReports: number;
  drafts: number;
  inReview: number;
  live: number;
  weeklyUntil: string | null;
  weeklyAhead: number;
  weeklyUnplanned: number;
  totals: Record<string, number>;
};
export type CaseRow = {
  puzzleId: string | null;
  draftId: string | null;
  kind: CaseKind;
  slug: string | null;
  title: string | null;
  state: CaseState;
  reviewStatus: string;
  difficulty: string | null;
  open: boolean;
  publishAt: string | null;
  draftStatus: "writing" | "review" | null;
  reports: number;
};
export type Playtest = { id: string; group: string; players: number; solved: boolean; minutes: number | null; fair: boolean | null; notes: string | null };
export type CaseFile = {
  puzzleId: string | null;
  live: CaseData | null;
  state: CaseState;
  reviewStatus: string | null;
  publishAt: string | null;
  draft: { id: string; data: CaseData; status: "writing" | "review"; note: string; version: number; updatedAt: string } | null;
  inUse: number;
  versions: Array<{ id: string; replacedAt: string; data: CaseData }>;
  playtests: Playtest[];
};
export type PlanRow = {
  puzzleId: string;
  title: string;
  difficulty: string;
  number: number | null;
  state: CaseState;
  day: string | null;
  started: number;
  finished: number;
  solved: number;
};
export type ReportItem = {
  kind: "case" | "pack" | "chat" | "player";
  targetId: string;
  count: number;
  firstAt: string;
  lastAt: string;
  resolution: "dismissed" | "removed" | "fixed" | null;
  snapshot: { title?: string; name?: string; text?: string };
  details: Array<{ reason: ReportReason; note: string | null; at: string }>;
  puzzleId: string | null;
  packId: string | null;
  community: boolean | null;
  private: boolean | null;
  offline: boolean;
  content: { title: string; scenario: string; solution: string } | null;
};

export const isAdmin = (db: Client) => callRpc<boolean>(db, "is_admin");
export const getOverview = (db: Client) => callRpc<Overview>(db, "admin_overview");
export const listCases = (db: Client, filter: { kind: CaseKind | null; state: string | null; search: string; offset: number }) =>
  callRpc<{ total: number; items: CaseRow[] }>(db, "admin_list_cases", {
    kind_input: filter.kind, state_input: filter.state, search_input: filter.search.trim(), offset_input: filter.offset,
  });
export const getCaseFile = (db: Client, id: { puzzleId?: string | null; draftId?: string | null }) =>
  callRpc<CaseFile | null>(db, "admin_get_case", { puzzle_id_input: id.puzzleId ?? null, draft_id_input: id.puzzleId ? null : (id.draftId ?? null) });
export const saveDraft = (db: Client, draft: { data: CaseData; draftId: string | null; puzzleId: string | null; version: number | null; note: string }) =>
  callRpc<{ id: string; version: number }>(db, "admin_save_draft", {
    data_input: draft.data, draft_id_input: draft.draftId, puzzle_id_input: draft.puzzleId, version_input: draft.version, note_input: draft.note,
  });
export const setDraftStatus = (db: Client, draftId: string, status: "writing" | "review") =>
  callRpc<void>(db, "admin_set_draft_status", { draft_id_input: draftId, status_input: status });
export const discardDraft = (db: Client, draftId: string, version: number) =>
  callRpc<void>(db, "admin_discard_draft", { draft_id_input: draftId, version_input: version });
export const publishDraft = (db: Client, draftId: string, version: number) =>
  callRpc<string>(db, "admin_publish_draft", { draft_id_input: draftId, version_input: version });
export const setCaseState = (db: Client, puzzleId: string, action: "online" | "offline" | "open" | "closed") =>
  callRpc<void>(db, "admin_set_case_state", { puzzle_id_input: puzzleId, action_input: action });
export const getPlan = (db: Client) => callRpc<PlanRow[]>(db, "admin_weekly_plan");
export const schedule = (db: Client, puzzleId: string, day: string | null) =>
  callRpc<void>(db, "admin_schedule", { puzzle_id_input: puzzleId, day_input: day });
export const addPlaytest = (db: Client, puzzleId: string, test: Omit<Playtest, "id">) =>
  callRpc<void>(db, "admin_add_playtest", {
    puzzle_id_input: puzzleId, group_input: test.group, players_input: test.players, solved_input: test.solved,
    minutes_input: test.minutes, fair_input: test.fair, notes_input: test.notes,
  });
export const removePlaytest = (db: Client, id: string) => callRpc<void>(db, "admin_remove_playtest", { id_input: id });
export const listReports = (db: Client, open: boolean, offset = 0) =>
  callRpc<{ total: number; items: ReportItem[] }>(db, "admin_list_reports", { open_input: open, offset_input: offset });
export const resolveReport = (db: Client, item: Pick<ReportItem, "kind" | "targetId">, action: "dismiss" | "remove" | "fixed") =>
  callRpc<void>(db, "admin_resolve_report", { kind_input: item.kind, target_id_input: item.targetId, action_input: action });
