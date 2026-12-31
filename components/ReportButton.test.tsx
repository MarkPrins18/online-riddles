// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithIntl } from "@/lib/i18n/testUtils";
import { reportContent } from "@/lib/supabase/caseFlow";
import { ReportButton, ReportDialog } from "./ReportButton";

vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn(() => ({})) }));
vi.mock("@/lib/supabase/authSession", () => ({ ensureAnonymousSession: vi.fn() }));
vi.mock("@/lib/supabase/caseFlow", () => ({ reportContent: vi.fn() }));

beforeEach(() => {
  vi.mocked(reportContent).mockReset().mockResolvedValue(undefined);
});

describe("ReportButton", () => {
  it("sends the reason and the note, and says so", async () => {
    renderWithIntl(<ReportButton item={{ kind: "case", target: "p1" }} />);
    await userEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    await userEvent.click(screen.getByRole("radio", { name: "Offensive or inappropriate" }));
    await userEvent.type(screen.getByRole("textbox"), "  about line two ");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(reportContent).toHaveBeenCalledWith({}, { kind: "case", target: "p1" }, "offensive", "about line two");
    expect(await screen.findByRole("status")).toBeInTheDocument();
  });

  it("keeps what you wrote when sending fails", async () => {
    vi.mocked(reportContent).mockRejectedValue(new Error("offline"));
    renderWithIntl(<ReportButton item={{ kind: "pack", target: "p1" }} />);
    await userEvent.click(screen.getByRole("button"));
    await userEvent.click(screen.getAllByRole("radio")[0]);
    await userEvent.type(screen.getByRole("textbox"), "still here");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("still here");
  });

  it("only offers reasons that make sense for a chat message, and tells whether it was reported", async () => {
    const onClose = vi.fn();
    renderWithIntl(<ReportDialog item={{ kind: "chat", target: "m1" }} onClose={onClose} />);
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenLastCalledWith(false);
    await userEvent.click(screen.getAllByRole("radio")[0]);
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("status");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenLastCalledWith(true);
  });
});
