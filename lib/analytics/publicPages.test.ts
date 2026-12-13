import { describe, expect, it } from "vitest";
import { publicPage } from "./publicPages";

describe("analytics public-page allowlist", () => {
  it.each(["/", "/nl", "/community", "/nl/community"])("allows %s", (path) => {
    expect(publicPage(path)?.path).toBe(path);
  });
  it.each(["/room/A1B2C3", "/profile", "/auth/callback", "/?code=ABC123", "/nl#private", "/community/private-name", "https://example.com/", null])("rejects %s", (path) => {
    expect(publicPage(path)).toBeNull();
  });
});
