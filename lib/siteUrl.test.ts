import { afterEach, describe, expect, it, vi } from "vitest";
import { getSiteHost, getSiteUrl, localizedPath } from "./siteUrl";

describe("getSiteUrl", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("never answers localhost in a production build", () => {
    vi.stubEnv("NODE_ENV", "production");
    for (const value of ["", "   "]) {
      vi.stubEnv("NEXT_PUBLIC_SITE_URL", value);
      expect(getSiteUrl()).toBe("https://detectivenights.com");
    }
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    vi.stubEnv("VERCEL_ENV", "production");
    expect(getSiteUrl()).toBe("https://detectivenights.com");
    expect(getSiteHost()).toBe("detectivenights.com");
  });

  it("uses the configured address, without its trailing slash", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://preview.example.com/");
    expect(getSiteUrl()).toBe("https://preview.example.com");
  });

  it("prefixes Dutch only", () => {
    expect(localizedPath("en", "/")).toBe("/");
    expect(localizedPath("nl", "/")).toBe("/nl");
    expect(localizedPath("nl", "/cases")).toBe("/nl/cases");
    expect(localizedPath("en", "/cases")).toBe("/cases");
  });
});
