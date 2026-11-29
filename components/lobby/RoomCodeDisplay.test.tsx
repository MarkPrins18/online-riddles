// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithIntl } from "@/lib/i18n/testUtils";
import { RoomCodeDisplay } from "./RoomCodeDisplay";

describe("RoomCodeDisplay", () => {
  it("shows the room code and a QR code for joining at the same table", () => {
    renderWithIntl(<RoomCodeDisplay code="ABC123" />);
    expect(screen.getByText("ABC123")).toBeInTheDocument();
    expect(screen.getByText("Scan to join")).toBeInTheDocument();
    expect(screen.getByTitle("QR code with the invite link")).toBeInTheDocument();
  });
});
