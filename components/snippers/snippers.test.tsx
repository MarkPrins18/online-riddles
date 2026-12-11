// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithIntl } from "@/lib/i18n/testUtils";
import type { Player } from "@/types/player";
import type { Question } from "@/types/question";
import { SnippersAskForm } from "./SnippersAskForm";
import { SnippersLog } from "./SnippersLog";
import { SnippersSolvePanel } from "./SnippersSolvePanel";
import { askSnippersQuestion, flagSnippersLie, submitSnippersSolution } from "@/lib/supabase/snippers";

vi.mock("@/lib/supabase/snippers", () => ({
  askSnippersQuestion: vi.fn(),
  expireSnippersQuestion: vi.fn(),
  flagSnippersLie: vi.fn(),
  submitSnippersSolution: vi.fn(),
}));

const START = Date.parse("2026-01-01T00:00:00.000Z");

function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    id: "me",
    room_id: "room1",
    user_id: null,
    name: "Sanne",
    is_narrator: false,
    score: 0,
    is_host: false,
    is_spectator: false,
    joined_at: "2026-01-01T00:00:00.000Z",
    coins: 5,
    coins_refilled_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeQuestion(overrides: Partial<Question> = {}): Question {
  return {
    id: "q1",
    room_id: "room1",
    puzzle_id: "p",
    player_id: "me",
    player_name: "Sanne",
    text: "Was it raining?",
    answer: null,
    answered_at: null,
    custom_response: null,
    is_best_question: false,
    round: 0,
    created_at: "2026-01-01T00:00:00.000Z",
    refund_blocked: false,
    target_player_id: "daan",
    lie_confirmed: false,
    ...overrides,
  };
}

const me = makePlayer();
const daan = makePlayer({ id: "daan", name: "Daan" });
const lot = makePlayer({ id: "lot", name: "Lot" });

beforeEach(() => {
  vi.mocked(askSnippersQuestion).mockReset();
  vi.mocked(flagSnippersLie).mockReset();
  vi.mocked(submitSnippersSolution).mockReset();
});

describe("SnippersAskForm", () => {
  const base = { supabase: {} as never, roomId: "room1", puzzleId: "p", round: 0, others: [daan, lot], now: START };

  it("asks the chosen player", async () => {
    vi.mocked(askSnippersQuestion).mockResolvedValue(makeQuestion());
    renderWithIntl(<SnippersAskForm {...base} me={me} openQuestion={null} />);

    await userEvent.selectOptions(screen.getByLabelText("Ask who?"), "daan");
    await userEvent.type(screen.getByLabelText("Your question"), "Was it raining?");
    await userEvent.click(screen.getByRole("button", { name: "Ask (1 coin)" }));

    await waitFor(() =>
      expect(askSnippersQuestion).toHaveBeenCalledWith(
        {},
        expect.objectContaining({ targetPlayerId: "daan", text: "Was it raining?", playerId: "me" })
      )
    );
  });

  it("can't ask without coins", () => {
    renderWithIntl(<SnippersAskForm {...base} me={makePlayer({ coins: 0 })} openQuestion={null} />);
    expect(screen.getByRole("button", { name: "Ask (1 coin)" })).toBeDisabled();
    expect(screen.getByText(/out of coins/)).toBeInTheDocument();
  });

  it("shows the wait, then the take-back button after 30s", () => {
    const open = makeQuestion();
    const { unmount } = renderWithIntl(<SnippersAskForm {...base} me={me} openQuestion={open} />);
    expect(screen.getByText("Waiting for Daan to answer...")).toBeInTheDocument();
    expect(screen.getByText("You can take it back in 30s.")).toBeInTheDocument();
    unmount();

    renderWithIntl(<SnippersAskForm {...base} now={START + 31_000} me={me} openQuestion={open} />);
    expect(screen.getByRole("button", { name: "Take back (coin returns)" })).toBeInTheDocument();
  });

  it("explains a SN001 refusal", async () => {
    vi.mocked(askSnippersQuestion).mockRejectedValue({ code: "SN001", message: "open" });
    renderWithIntl(<SnippersAskForm {...base} me={me} openQuestion={null} />);
    await userEvent.selectOptions(screen.getByLabelText("Ask who?"), "lot");
    await userEvent.type(screen.getByLabelText("Your question"), "Hi?");
    await userEvent.click(screen.getByRole("button", { name: "Ask (1 coin)" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Wait until your open question");
  });
});

describe("SnippersLog", () => {
  const players = [me, daan, lot];
  const answered = makeQuestion({ id: "q1", answer: "no" });

  it("hides the lie button before the reveal", () => {
    renderWithIntl(
      <SnippersLog supabase={{} as never} questions={[answered]} players={players} playerId="me" isRevealed={false} canFlag flags={[]} />
    );
    expect(screen.getByText("Sanne → Daan")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Lie!" })).not.toBeInTheDocument();
  });

  it("flags after the reveal, but never your own answer", async () => {
    vi.mocked(flagSnippersLie).mockResolvedValue(undefined);
    const toMe = makeQuestion({ id: "q2", player_id: "daan", player_name: "Daan", target_player_id: "me", answer: "yes" });
    renderWithIntl(
      <SnippersLog supabase={{} as never} questions={[answered, toMe]} players={players} playerId="me" isRevealed canFlag flags={[]} />
    );
    const buttons = screen.getAllByRole("button", { name: "Lie!" });
    expect(buttons).toHaveLength(1);
    await userEvent.click(buttons[0]);
    expect(flagSnippersLie).toHaveBeenCalledWith({}, "q1", "me");
  });

  it("stamps a confirmed lie", () => {
    renderWithIntl(
      <SnippersLog
        supabase={{} as never}
        questions={[makeQuestion({ answer: "no", lie_confirmed: true })]}
        players={players}
        playerId="me"
        isRevealed
        canFlag
        flags={[]}
      />
    );
    expect(screen.getByText("Lie")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Lie!" })).not.toBeInTheDocument();
  });
});

describe("SnippersSolvePanel", () => {
  const options = [1, 2, 3, 4, 5, 6].map((pos) => ({ pos, choices: [`A${pos}`, `B${pos}`, `C${pos}`] }));

  it("submits once all six are picked, in fragment order, and reports a miss", async () => {
    vi.mocked(submitSnippersSolution).mockResolvedValue(4);
    renderWithIntl(
      <SnippersSolvePanel supabase={{} as never} playerId="me" locale="en" options={[...options].reverse()} coins={2} onClose={() => {}} />
    );
    const submit = screen.getByRole("button", { name: "Submit" });
    expect(submit).toBeDisabled();
    for (const pos of [1, 2, 3, 4, 5, 6]) await userEvent.click(screen.getByLabelText(`B${pos}`));
    await userEvent.click(submit);

    expect(submitSnippersSolution).toHaveBeenCalledWith({}, "me", "en", [1, 1, 1, 1, 1, 1]);
    expect(await screen.findByText("4 of 6 right. Not there yet.")).toBeInTheDocument();
  });
});
