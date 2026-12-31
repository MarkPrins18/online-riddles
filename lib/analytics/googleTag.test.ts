// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { disableGoogleTag, externalReferrer, recordRoomCreated, trackPublicPage } from "./googleTag";
import { analyticsChoiceKey } from "./publicPages";

const id = "G-TEST123";
const tagId = "detective-nights-google-tag";
const globals = window as unknown as { dataLayer?: Array<ArrayLike<unknown>>; gtag?: unknown; [key: string]: unknown };
const commands = () => (globals.dataLayer ?? []).map((args) => Array.from(args));

afterEach(() => {
  disableGoogleTag(id);
  localStorage.clear();
  document.getElementById(tagId)?.remove();
  delete globals.dataLayer;
  delete globals.gtag;
  delete globals[`ga-disable-${id}`];
  window.history.replaceState(null, "", "/");
  vi.unstubAllEnvs();
});

describe("public Google tag", () => {
  it("does not create a script or queue without analytics consent", () => {
    trackPublicPage(id, "/");
    localStorage.setItem(analyticsChoiceKey, "no");
    trackPublicPage(id, "/nl");
    expect(document.getElementById(tagId)).toBeNull();
    expect(commands()).toEqual([]);
  });

  it("does not load the tag on a private page or a URL containing query data", () => {
    localStorage.setItem(analyticsChoiceKey, "yes");
    trackPublicPage(id, "/room/SECRET");
    window.history.replaceState(null, "", "/?code=SECRET");
    trackPublicPage(id, "/");
    expect(document.getElementById(tagId)).toBeNull();
  });

  it("queues consent before script load, sends one view per public navigation and only aggregate room creation", () => {
    localStorage.setItem(analyticsChoiceKey, "yes");
    vi.stubEnv("NEXT_PUBLIC_GA4_MEASUREMENT_ID", id);
    trackPublicPage(id, "/");
    trackPublicPage(id, "/");
    recordRoomCreated();
    trackPublicPage(id, "/nl/community");
    expect(document.querySelectorAll(`#${tagId}`)).toHaveLength(1);
    expect(commands().slice(0, 2).map((cmd) => cmd.slice(0, 2))).toEqual([
      ["consent", "default"], ["consent", "update"],
    ]);
    const events = commands().filter((cmd) => cmd[0] === "event");
    expect(events.map((cmd) => cmd[1])).toEqual(["page_view", "create_room", "page_view"]);
    expect(events[1][2]).toEqual({
      page_location: new URL("/", location.origin).href, page_title: "Detective Nights",
      page_referrer: "", send_to: id,
    });
    disableGoogleTag(id);
    recordRoomCreated();
    expect(commands().filter((cmd) => cmd[0] === "event")).toHaveLength(3);
  });

  it("never passes through a referrer's path, query or same-origin URL", () => {
    expect(externalReferrer("https://source.example/a?secret=value", location.origin)).toBe("https://source.example");
    expect(externalReferrer(new URL("/room/SECRET", location.origin).href, location.origin)).toBe("");
  });
});
