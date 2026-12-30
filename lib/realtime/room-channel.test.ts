import { describe, expect, it, vi } from "vitest";
import { subscribeToRoom } from "./room-channel";

function fakeClient() {
  const listeners: Array<{ type: string; callback: (payload: unknown) => void }> = [];
  const channel: Record<string, unknown> = {};
  channel.on = vi.fn((type: string, _filter: unknown, callback: (payload: unknown) => void) => {
    listeners.push({ type, callback });
    return channel;
  });
  channel.subscribe = vi.fn(() => channel);
  const client = { channel: vi.fn(() => channel) };
  return { client, listeners };
}

describe("subscribeToRoom", () => {
  it("gives every connection its own presence key, so leaving is noticed", () => {
    const { client } = fakeClient();
    subscribeToRoom(client as never, "room-1", {});
    subscribeToRoom(client as never, "room-1", {});
    const keys = client.channel.mock.calls.map((call) => (call as unknown as [string, { config: { presence: { key: string } } }])[1].config.presence.key);
    expect(keys[0]).not.toBe(keys[1]);
    expect(keys).not.toContain("room-1");
  });

  it("reports when database changes really start streaming, not when the socket opens", () => {
    const { client, listeners } = fakeClient();
    const onStreaming = vi.fn();
    subscribeToRoom(client as never, "room-1", { onStreaming });
    const system = listeners.find((l) => l.type === "system")!;
    system.callback({ extension: "system", status: "ok" });
    system.callback({ extension: "postgres_changes", status: "error" });
    expect(onStreaming).not.toHaveBeenCalled();
    system.callback({ extension: "postgres_changes", status: "ok" });
    expect(onStreaming).toHaveBeenCalledTimes(1);
  });
});
