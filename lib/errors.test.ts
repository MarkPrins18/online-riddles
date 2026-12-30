import { describe, expect, it } from "vitest";
import { getErrorMessage } from "./errors";

describe("getErrorMessage", () => {
  it("passes on messages meant for players", () => {
    expect(getErrorMessage({ code: "RM001", message: "Deze kamer zit vol" }, "x")).toBe("Deze kamer zit vol");
    expect(getErrorMessage(new Error("Kies een naam"), "x")).toBe("Kies een naam");
  });
  it("keeps database and network jargon away from players", () => {
    expect(getErrorMessage({ code: "42501", message: "new row violates row-level security policy" }, "x")).toBe("x");
    expect(getErrorMessage({ code: "PGRST202", message: "Could not find the function" }, "x")).toBe("x");
    expect(getErrorMessage(new TypeError("Failed to fetch"), "x")).toBe("x");
    expect(getErrorMessage(null, "x")).toBe("x");
  });
});
