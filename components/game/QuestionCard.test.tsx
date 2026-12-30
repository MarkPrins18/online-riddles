// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithIntl } from "@/lib/i18n/testUtils";
import { makeQuestion } from "@/lib/testing/fixtures";
import { answerQuestion } from "@/lib/supabase/questions";
import { QuestionCard } from "./QuestionCard";

vi.mock("@/lib/supabase/questions", () => ({
  answerQuestion: vi.fn(), answerQuestionCustom: vi.fn(), markBestQuestion: vi.fn(), unmarkBestQuestion: vi.fn(),
}));

const card = (question: ReturnType<typeof makeQuestion>, narrating: boolean) =>
  renderWithIntl(<QuestionCard supabase={{} as never} roomId="room-1" round={0} question={question} narrating={narrating} coinsMode={false} />);

beforeEach(() => vi.clearAllMocks());

describe("QuestionCard", () => {
  it("lets the narrator answer with one tap", async () => {
    card(makeQuestion(), true);
    await userEvent.click(screen.getByRole("button", { name: "Yes" }));
    expect(answerQuestion).toHaveBeenCalledWith(expect.anything(), "q1", "yes", expect.anything());
  });

  it("lets the narrator correct a slip afterwards", async () => {
    card(makeQuestion({ answer: "yes" }), true);
    expect(screen.queryByRole("button", { name: "No" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Change answer" }));
    await userEvent.click(screen.getByRole("button", { name: "No" }));
    expect(answerQuestion).toHaveBeenCalledWith(expect.anything(), "q1", "no", expect.anything());
  });

  it("shows everyone that an answer was corrected, and what it was", () => {
    card(makeQuestion({ answer: "no", corrected_from: "yes", corrected_at: "2026-01-01T00:02:00.000Z" }), false);
    expect(screen.getByText("Corrected. This used to say: Yes")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change answer" })).not.toBeInTheDocument();
  });
});
