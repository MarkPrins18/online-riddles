// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteMyAccount, finishPendingHandover, verifyEmailCode } from "./accountAuth";

/** A client that remembers the order things happened in. */
function fakeClient(results: Record<string, { data?: unknown; error?: unknown }> = {}) {
  const calls: string[] = [];
  return {
    calls,
    client: {
      rpc: vi.fn(async (name: string) => {
        calls.push(name);
        return { data: null, error: null, ...results[name] };
      }),
      auth: {
        verifyOtp: vi.fn(async () => {
          calls.push("verifyOtp");
          return { error: null, ...results.verifyOtp };
        }),
        signOut: vi.fn(async () => {
          calls.push("signOut");
          return { error: null };
        }),
      },
    } as never,
  };
}

beforeEach(() => window.localStorage.clear());

describe("signing in with a code", () => {
  it("takes along what the anonymous player had", async () => {
    const { client, calls } = fakeClient({ start_handover: { data: "ticket" } });
    await verifyEmailCode(client, "a@example.com", "123456");
    expect(calls).toEqual(["start_handover", "verifyOtp", "finish_handover"]);
    expect(window.localStorage.getItem("ors-handover")).toBeNull();
  });

  it("keeps the ticket when handing over fails, and tries again later", async () => {
    const broken = fakeClient({ start_handover: { data: "ticket" }, finish_handover: { error: new Error("offline") } });
    await verifyEmailCode(broken.client, "a@example.com", "123456");
    expect(window.localStorage.getItem("ors-handover")).toBe("ticket");
    const later = fakeClient();
    await finishPendingHandover(later.client);
    expect(later.calls).toEqual(["finish_handover"]);
    expect(window.localStorage.getItem("ors-handover")).toBeNull();
  });

  it("leaves no ticket behind after a wrong code", async () => {
    const { client } = fakeClient({ start_handover: { data: "ticket" }, verifyOtp: { error: new Error("wrong") } });
    await expect(verifyEmailCode(client, "a@example.com", "000000")).rejects.toThrow("wrong");
    expect(window.localStorage.getItem("ors-handover")).toBeNull();
  });
});

describe("deleting an account", () => {
  it("only signs out and clears the browser once the server has deleted it", async () => {
    window.localStorage.setItem("ors-x", "1");
    const failing = fakeClient({ delete_my_account: { error: new Error("no") } });
    await expect(deleteMyAccount(failing.client, null)).rejects.toThrow();
    expect(failing.calls).toEqual(["delete_my_account"]);
    const working = fakeClient();
    await deleteMyAccount(working.client, "a@example.com");
    expect(working.calls).toEqual(["delete_my_account", "signOut"]);
  });
});
