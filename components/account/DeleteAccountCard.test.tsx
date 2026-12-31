// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithIntl } from "@/lib/i18n/testUtils";
import { deleteMyAccount } from "@/lib/supabase/accountAuth";
import { DeleteAccountCard } from "./DeleteAccountCard";

vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn(() => ({})) }));
vi.mock("@/lib/supabase/accountAuth", () => ({ deleteMyAccount: vi.fn() }));

beforeEach(() => {
  vi.mocked(deleteMyAccount).mockReset().mockResolvedValue(undefined);
});

describe("DeleteAccountCard", () => {
  it("doesn't delete anything until the right address is typed", async () => {
    renderWithIntl(<DeleteAccountCard email="sam@example.com" />);
    await userEvent.click(screen.getByRole("button"));
    const confirm = screen.getByRole("button", { name: /delete everything/i });
    expect(confirm).toBeDisabled();
    await userEvent.type(screen.getByRole("textbox"), "kim@example.com");
    expect(confirm).toBeDisabled();
    await userEvent.clear(screen.getByRole("textbox"));
    await userEvent.type(screen.getByRole("textbox"), "Sam@Example.com");
    await userEvent.click(confirm);
    expect(deleteMyAccount).toHaveBeenCalledWith({}, "Sam@Example.com");
    expect(await screen.findByRole("status")).toBeInTheDocument();
  });

  it("stays open with an explanation when it fails", async () => {
    vi.mocked(deleteMyAccount).mockRejectedValue(new Error("offline"));
    renderWithIntl(<DeleteAccountCard email={null} />);
    await userEvent.click(screen.getByRole("button"));
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /delete everything/i }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /delete everything/i })).toBeEnabled();
  });
});
