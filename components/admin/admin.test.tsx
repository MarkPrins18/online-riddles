// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAccountStatus } from "@/lib/supabase/accountAuth";
import * as admin from "@/lib/supabase/admin";
import { CaseEditor } from "./CaseEditor";
import { AdminClient } from "./AdminClient";
import { mondaysFrom } from "./labels";

vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn(() => ({})) }));
vi.mock("@/lib/supabase/accountAuth", () => ({ getAccountStatus: vi.fn() }));
vi.mock("@/components/account/AccountModal", () => ({ AccountModal: () => null }));
vi.mock("@/components/cases/TellerView", () => ({ TellerView: () => null }));
vi.mock("@/lib/supabase/admin");

beforeEach(() => {
  vi.resetAllMocks();
  window.location.hash = "";
});

describe("the door", () => {
  it.each([
    [null, false, "Log in met het e-mailadres van een beheerder."],
    [{ id: "u", email: null, isAnonymous: true }, true, "Log in met het e-mailadres van een beheerder."],
    [{ id: "u", email: "a@example.com", isAnonymous: false }, false, /geen beheerder/],
  ])("stays closed for %j", async (status, isAdmin, text) => {
    vi.mocked(getAccountStatus).mockResolvedValue(status);
    vi.mocked(admin.isAdmin).mockResolvedValue(isAdmin);
    render(<AdminClient />);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(admin.getOverview).not.toHaveBeenCalled();
  });
});

describe("planning", () => {
  it("lists the coming Mondays, never today", () => {
    expect(mondaysFrom(new Date(2026, 11, 31), 2)).toEqual(["2027-01-04", "2027-01-11"]);
    expect(mondaysFrom(new Date(2027, 0, 4), 1)).toEqual(["2027-01-11"]);
    expect(mondaysFrom(new Date(2027, 0, 3), 1)).toEqual(["2027-01-04"]);
  });
});

describe("the editor", () => {
  it("won't publish an unfinished case, but does keep it as a draft", async () => {
    vi.mocked(admin.saveDraft).mockResolvedValue({ id: "d1", version: 1 });
    render(<CaseEditor address="nieuw-classic" />);
    await userEvent.type(screen.getByLabelText("Titel NL"), "Een Nieuwe Zaak");
    expect(screen.getByLabelText("Adres")).toHaveValue("een-nieuwe-zaak");
    expect(screen.getByRole("button", { name: "Keur goed en publiceer" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Bewaar concept" }));
    await waitFor(() => expect(admin.saveDraft).toHaveBeenCalledTimes(1));
    expect(vi.mocked(admin.saveDraft).mock.calls[0][1]).toMatchObject({ draftId: null, puzzleId: null, version: null });
    expect(window.location.hash).toBe("#zaak/concept-d1");
  });

  it("explains it when someone else changed the case in the meantime", async () => {
    vi.mocked(admin.saveDraft).mockRejectedValue({ code: "AD409", message: "Iemand anders heeft dit concept net aangepast" });
    render(<CaseEditor address="nieuw-weekly" />);
    await userEvent.type(screen.getByLabelText("Titel NL"), "X");
    await userEvent.click(screen.getByRole("button", { name: "Bewaar concept" }));
    expect(await screen.findByText("Iemand anders heeft dit concept net aangepast")).toBeInTheDocument();
    expect(screen.getByLabelText("Titel NL")).toHaveValue("X");
  });
});
