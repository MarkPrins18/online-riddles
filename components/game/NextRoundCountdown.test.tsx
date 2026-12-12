// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithIntl } from "@/lib/i18n/testUtils";
import { NextRoundCountdown } from "./NextRoundCountdown";

describe("NextRoundCountdown", () => {
  it("shows only the countdown for players", () => {
    renderWithIntl(<NextRoundCountdown seconds={8} />);
    expect(screen.getByText("Next round is about to start!")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("gives the host a button to start the next case now", async () => {
    const onClick = vi.fn();
    renderWithIntl(<NextRoundCountdown seconds={8} heading="Lie check" action={{ label: "Next case", onClick }} />);
    expect(screen.getByText("Lie check")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next case" }));
    expect(onClick).toHaveBeenCalledOnce();
  });
});
