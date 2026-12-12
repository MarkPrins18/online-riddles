// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithIntl } from "@/lib/i18n/testUtils";
import { RoomCodeDisplay } from "./RoomCodeDisplay";

// jsdom has no matchMedia; the code's flap animation (SplitFlapText) asks
// for prefers-reduced-motion. Reduced motion: show the code straight away.
beforeAll(() => {
  window.matchMedia = ((query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});

describe("RoomCodeDisplay", () => {
  it("shows the room code and a QR code for joining at the same table", () => {
    renderWithIntl(<RoomCodeDisplay code="ABC123" />);
    expect(screen.getByText("ABC123")).toBeInTheDocument();
    expect(screen.getByText("Scan to join")).toBeInTheDocument();
    expect(screen.getByTitle("QR code with the invite link")).toBeInTheDocument();
  });
});
