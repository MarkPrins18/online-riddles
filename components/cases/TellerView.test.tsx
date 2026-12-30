// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithIntl } from "@/lib/i18n/testUtils";
import { TellerView } from "./TellerView";

const sheet = {
  solution: "It was her husband.",
  core: [{ position: 0, text: "He was the bidder" }],
  details: [{ position: 1, text: "They share savings" }],
  hints: [{ position: 0, text: "Look at the phone." }, { position: 1, text: "Look at Joost." }],
};

beforeEach(() => {
  window.scrollTo = vi.fn();
});

describe("TellerView", () => {
  it("shows nothing secret while the story is being read out", () => {
    renderWithIntl(<TellerView title="The lamp" scenario="A lamp." sheet={sheet} afterReveal={null} onLeave={vi.fn()} />);
    expect(screen.queryByText(/husband/)).not.toBeInTheDocument();
    expect(screen.queryByText("He was the bidder")).not.toBeInTheDocument();
  });

  it("walks from story to telling to reveal, with hints one at a time", async () => {
    renderWithIntl(<TellerView title="The lamp" scenario="A lamp." sheet={sheet} afterReveal={<p>next</p>} onLeave={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Done. Show me the solution" }));
    expect(screen.getByText("It was her husband.")).toBeInTheDocument();
    expect(screen.queryByText("Look at the phone.")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show a hint" }));
    expect(screen.getByText("Look at the phone.")).toBeInTheDocument();
    expect(screen.queryByText("Look at Joost.")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "He was the bidder" }));
    expect(screen.getByText("They've got it! Time for the reveal.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reveal the case" }));
    expect(screen.getByText("next")).toBeInTheDocument();
  });

  it("works for a home-made case without facts or hints", async () => {
    renderWithIntl(<TellerView title="T" scenario="S" sheet={{ solution: "Sol", core: [], details: [], hints: [] }} afterReveal={null} onLeave={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Done. Show me the solution" }));
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByText("They've got it! Time for the reveal.")).not.toBeInTheDocument();
  });
});
