// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithIntl } from "@/lib/i18n/testUtils";
import { makePlayer, makeQuestion, makeRoom } from "@/lib/testing/fixtures";
import { rejectGuess, resolveCase, setFactFound } from "@/lib/supabase/caseFlow";
import { answerQuestion } from "@/lib/supabase/questions";
import type { CaseProgress } from "@/types/case";
import type { Guess } from "@/types/guess";
import type { Puzzle } from "@/types/puzzle";
import { NarratorDesk } from "./NarratorDesk";

vi.mock("@/lib/supabase/caseFlow", () => ({ resolveCase: vi.fn(), rejectGuess: vi.fn(), setFactFound: vi.fn() }));
vi.mock("@/lib/supabase/questions", () => ({ answerQuestion: vi.fn(), answerQuestionCustom: vi.fn(), markBestQuestion: vi.fn(), unmarkBestQuestion: vi.fn() }));
vi.mock("@/lib/supabase/hints", () => ({ sendHint: vi.fn() }));

const puzzle = { id: "case-1", title: "The lamp", scenario: "...", solution: "It was her husband." } as Puzzle;
const progress = (found: boolean[]): CaseProgress => ({
  puzzleId: "case-1",
  total: found.length,
  facts: found.map((f, i) => ({ position: i, kind: "core" as const, text: `Fact ${i + 1}`, found: f })),
  hints: [{ position: 0, text: "Look at the phone." }],
});
const theory = { id: "g1", player_name: "Daan", text: "Her husband was bidding", status: "pending", puzzle_id: "case-1" } as Guess;

function renderDesk(overrides: Partial<Parameters<typeof NarratorDesk>[0]> = {}) {
  const props = {
    supabase: {} as never, room: makeRoom({ narrator_id: "n" }), puzzle, progress: progress([false, false]), questions: [], guesses: [], hints: [],
    players: [makePlayer({ id: "n", name: "Noor" }), makePlayer({ id: "d", name: "Daan" })], me: makePlayer({ id: "n", name: "Noor" }),
    now: Date.parse("2026-01-01T00:00:10.000Z"), onSkip: vi.fn(), isSkipping: false, onProgressChange: vi.fn(), ...overrides,
  };
  renderWithIntl(<NarratorDesk {...props} />);
  return props;
}

beforeEach(() => vi.clearAllMocks());

describe("NarratorDesk", () => {
  it("has the solution, the facts and the written hints ready", () => {
    renderDesk();
    expect(screen.getByText("It was her husband.")).toBeInTheDocument();
    expect(screen.getByText("Fact 1")).toBeInTheDocument();
    expect(screen.getByText("Look at the phone.")).toBeInTheDocument();
  });

  it("never reveals on one tap while facts are still missing", async () => {
    renderDesk();
    await userEvent.click(screen.getByRole("button", { name: "Reveal the case" }));
    expect(resolveCase).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "No, just tell them" }));
    expect(resolveCase).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ solved: false, puzzleId: "case-1" }));
  });

  it("offers the reveal when everything is found, but leaves the moment to the narrator", () => {
    renderDesk({ progress: progress([true, true]) });
    expect(screen.getByText("They have everything. Time for the reveal?")).toBeInTheDocument();
    expect(resolveCase).not.toHaveBeenCalled();
  });

  it("puts a solution up for approval, in the players' own words", async () => {
    renderDesk({ guesses: [theory] });
    expect(screen.getByText("Her husband was bidding")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "That's it!" }));
    expect(resolveCase).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ solved: true, guessId: "g1" }));
  });

  it("can turn a solution down", async () => {
    renderDesk({ guesses: [theory] });
    await userEvent.click(screen.getByRole("button", { name: "Not yet" }));
    expect(rejectGuess).toHaveBeenCalledWith(expect.anything(), "g1", "en");
  });

  it("takes a tick back when saving it fails", async () => {
    vi.mocked(setFactFound).mockRejectedValueOnce(new Error("offline"));
    renderDesk();
    const box = screen.getByRole("checkbox", { name: "Fact 1" });
    await userEvent.click(box);
    await waitFor(() => expect(box).not.toBeChecked());
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("moves on to the next question as soon as an answer is saved", async () => {
    const first = makeQuestion({ id: "q1", text: "First?" });
    vi.mocked(answerQuestion).mockResolvedValueOnce({ ...first, answer: "yes" });
    renderDesk({ questions: [first, makeQuestion({ id: "q2", text: "Second?" })] });
    await userEvent.click(screen.getAllByRole("button", { name: "Yes" })[0]);
    expect(await screen.findByText("Answered (1)")).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Yes" })[0]);
    expect(answerQuestion).toHaveBeenLastCalledWith(expect.anything(), "q2", "yes", expect.anything());
  });

  it("only suggests a hint after a real silence", () => {
    const late = Date.parse("2026-01-01T00:20:00.000Z");
    const asked = makeQuestion({ answer: "no", answered_at: "2026-01-01T00:01:00.000Z", created_at: "2026-01-01T00:00:50.000Z" });
    renderDesk({ questions: [asked], now: late });
    expect(screen.getByText("It's been quiet for a while. Give a hint?")).toBeInTheDocument();
  });

  it("tells the narrator when someone knows the case", async () => {
    const props = renderDesk({ players: [makePlayer({ id: "n", name: "Noor" }), makePlayer({ id: "d", name: "Daan", wants_skip_puzzle: "case-1" })] });
    expect(screen.getByText(/Daan already knows this case/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Pick another case" }));
    expect(props.onSkip).toHaveBeenCalled();
  });
});
