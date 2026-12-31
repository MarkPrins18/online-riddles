// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithIntl } from "@/lib/i18n/testUtils";
import { DemoCase } from "./DemoCase";

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/supabase/caseFlow", () => ({ countMoment: vi.fn() }));

describe("DemoCase", () => {
  it("lets a visitor ask before it gives anything away", async () => {
    renderWithIntl(<DemoCase />);
    expect(screen.getByRole("button", { name: "Tap a question first" })).toBeDisabled();
    expect(screen.queryByText(/Lea is the mother/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Is Lea a teenager?" }));
    expect(screen.getByRole("button", { name: /Is Lea a teenager\?\s*No/ })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "What happened here?" }));
    expect(screen.getByText(/Lea is the mother/)).toBeInTheDocument();
  });
});
