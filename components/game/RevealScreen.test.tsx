// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen } from "@testing-library/react";
import { renderWithIntl } from "@/lib/i18n/testUtils";
import { makeRoom } from "@/lib/testing/fixtures";
import type { Puzzle } from "@/types/puzzle";
import { RevealScreen } from "./RevealScreen";

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));

const puzzle = { id: "case-1", title: "The lamp", scenario: "A lamp.", solution: "It was her husband.", is_community: false } as Puzzle;
const show = (isHost: boolean, extra = {}) => {
  const onContinue = vi.fn();
  renderWithIntl(
    <RevealScreen supabase={{} as never} room={makeRoom()} puzzle={puzzle} progress={null} outcome={undefined} isHost={isHost} hostName="Noor"
      isLast={false} nextNarratorName="Daan" onContinue={onContinue} isBusy={false} error={null} {...extra} />
  );
  return onContinue;
};

beforeEach(() => {
  vi.useFakeTimers();
  window.scrollTo = vi.fn();
});
afterEach(() => vi.useRealTimers());

describe("RevealScreen", () => {
  it("stays put for as long as the group wants", () => {
    const onContinue = show(true);
    act(() => void vi.advanceTimersByTime(60 * 60 * 1000));
    expect(onContinue).not.toHaveBeenCalled();
    expect(screen.getByText("It was her husband.")).toBeInTheDocument();
  });

  it("gives the button to the host and tells the rest who to look at", () => {
    show(false);
    expect(screen.queryByRole("button", { name: "Next case" })).not.toBeInTheDocument();
    expect(screen.getByText("Noor will start the next case.")).toBeInTheDocument();
  });

  it("shows the last solution before the results, not underneath them", () => {
    show(true, { isLast: true });
    expect(screen.getByText("It was her husband.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "See your evening" })).toBeInTheDocument();
  });
});
