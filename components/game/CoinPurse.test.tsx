// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithIntl } from "@/lib/i18n/testUtils";
import type { Player } from "@/types/player";
import { CoinPurse } from "./CoinPurse";
import { giveCoin } from "@/lib/supabase/coins";

vi.mock("@/lib/supabase/coins", () => ({
  giveCoin: vi.fn(),
}));

const mockedGiveCoin = vi.mocked(giveCoin);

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
    coins: 2,
    coins_refilled_at: "2026-01-01T00:00:00.000Z",
    co_narrator_puzzle: null,
    wants_skip_puzzle: null,
    ...overrides,
  };
}

const daan = makePlayer({ id: "daan", name: "Daan" });

beforeEach(() => {
  mockedGiveCoin.mockReset();
});

describe("CoinPurse", () => {
  it("shows the settled balance and the countdown to the next coin", () => {
    renderWithIntl(
      <CoinPurse supabase={{} as never} me={makePlayer()} teammates={[daan]} now={START + 100_000} />
    );
    // 100s after the last tick: one refill coin earned, 80s to the next.
    expect(screen.getByText("3 of 6 coins")).toBeInTheDocument();
    expect(screen.getByText("Next coin in 1:20")).toBeInTheDocument();
  });

  it("says the purse is full at the cap", () => {
    renderWithIntl(
      <CoinPurse supabase={{} as never} me={makePlayer({ coins: 6 })} teammates={[daan]} now={START} />
    );
    expect(screen.getByText("Purse full")).toBeInTheDocument();
  });

  it("gives a coin to the chosen teammate", async () => {
    mockedGiveCoin.mockResolvedValue(undefined);
    renderWithIntl(<CoinPurse supabase={{} as never} me={makePlayer()} teammates={[daan]} now={START} />);

    const give = screen.getByRole("button", { name: "Give" });
    expect(give).toBeDisabled();

    await userEvent.selectOptions(screen.getByLabelText("Give a coin to…"), "daan");
    await userEvent.click(give);

    await waitFor(() => expect(mockedGiveCoin).toHaveBeenCalledWith({}, "me", "daan"));
  });

  it("explains when the teammate's purse is already full", async () => {
    mockedGiveCoin.mockRejectedValue({ code: "CN002", message: "Recipient already has the maximum" });
    renderWithIntl(<CoinPurse supabase={{} as never} me={makePlayer()} teammates={[daan]} now={START} />);

    await userEvent.selectOptions(screen.getByLabelText("Give a coin to…"), "daan");
    await userEvent.click(screen.getByRole("button", { name: "Give" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Daan already has the maximum.");
  });

  it("can't give with an empty purse", async () => {
    renderWithIntl(
      <CoinPurse supabase={{} as never} me={makePlayer({ coins: 0 })} teammates={[daan]} now={START} />
    );
    await userEvent.selectOptions(screen.getByLabelText("Give a coin to…"), "daan");
    expect(screen.getByRole("button", { name: "Give" })).toBeDisabled();
  });
});
