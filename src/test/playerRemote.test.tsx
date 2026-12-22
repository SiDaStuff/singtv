import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlayerScreen, type PlayTarget } from "../components/PlayerScreen";
import { nav } from "../lib/spatialNav";
import { __resetConfigForTests } from "../lib/services";
import { getSeasonEpisodes } from "../lib/omdb";

vi.mock("../lib/omdb", () => ({ getSeasonEpisodes: vi.fn().mockResolvedValue([
  { episode: 1, title: "First episode", imdbId: null },
]) }));

const target: PlayTarget = { kind: "movie", item: {
  id: "omdb:tt0133093", imdbId: "tt0133093", tmdbId: 603, title: "The Matrix",
  type: "movie", year: "1999", posterUrl: null, runtime: null, rating: null, genres: [],
  plot: null, director: null, cast: [], rated: null, country: null, language: null,
  awards: null, seasons: null, totalSeasons: null,
} };
let root: Root;
let container: HTMLDivElement;
let frame: HTMLIFrameElement;
const onExit = vi.fn();

async function press(key: string, options: KeyboardEventInit = {}) {
  let event!: KeyboardEvent;
  await act(async () => {
    // Matches MainActivity.dispatchKeyToWeb exactly: event.target is window.
    event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options });
    window.dispatchEvent(event);
  });
  return event;
}

async function playing() {
  await act(async () => {
    frame.dispatchEvent(new Event("load"));
    window.dispatchEvent(new MessageEvent("message", { origin: "https://keepfast.st",
      data: { type: "PLAYER_EVENT", data: { event: "play", currentTime: 120, duration: 7200 } } }));
  });
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.mocked(getSeasonEpisodes).mockResolvedValue([{ episode: 1, title: "First episode", imdbId: null }]);
  localStorage.clear();
  __resetConfigForTests();
  nav.forgetScreen("player");
  nav.scopeScreen("home");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => { root.render(<PlayerScreen target={target} onExit={onExit} />); });
  frame = container.querySelector("iframe")!;
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("native movie remote input", () => {
  it("handles window-dispatched arrows, Select and Back after playback starts", async () => {
    await playing();
    expect(nav.current()).toBe("player-playpause");
    const event = await press("ArrowRight");
    expect(event.defaultPrevented).toBe(true);
    expect(nav.current()).toBe("player-scrubber");
    await press("ArrowDown");
    expect(nav.current()).toBe("player-mute");
    await press("ArrowUp");
    expect(nav.current()).toBe("player-back");
    await press("Enter");
    expect(onExit).toHaveBeenCalledOnce();
  });

  it("Back remains usable even when the iframe had focus", async () => {
    await playing();
    await act(async () => { frame.focus(); });
    await press("Escape");
    expect(onExit).toHaveBeenCalledOnce();
  });

  it("reclaims the last control rather than resetting selection when the embed takes focus", async () => {
    await playing();
    await act(async () => { nav.focus("player-mute"); });
    await act(async () => { frame.focus(); });
    expect(nav.current()).toBe("player-mute");
    expect(document.activeElement?.textContent).toBe("Mute");
    // A lost body focus may not emit focusin; the periodic check repairs it.
    await act(async () => { (document.activeElement as HTMLElement).blur(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(501); });
    expect(document.activeElement?.textContent).toBe("Mute");
  });

  it("Select wakes hidden controls first, then activates them on the next press", async () => {
    await playing();
    const post = vi.spyOn(frame.contentWindow!, "postMessage");
    await act(async () => { await vi.advanceTimersByTimeAsync(3501); });
    expect(container.querySelector(".player-overlay")?.getAttribute("aria-hidden")).toBe("true");
    await press("Enter");
    expect(container.querySelector(".player-overlay")?.getAttribute("aria-hidden")).toBe("false");
    expect(post).not.toHaveBeenCalled();
    await press("Enter");
    expect(post).toHaveBeenCalledWith({ type: "KF_CMD", cmd: "pause", value: undefined }, "https://keepfast.st");
  });

  it("native fullscreen exit reveals controls and restores their last focus", async () => {
    await playing();
    await act(async () => { nav.focus("player-mute"); });
    await act(async () => { await vi.advanceTimersByTimeAsync(3501); });
    await act(async () => { window.dispatchEvent(new CustomEvent("singtv:fullscreenexit")); });
    expect(container.querySelector(".player-overlay")?.getAttribute("aria-hidden")).toBe("false");
    expect(nav.current()).toBe("player-mute");
    expect(document.activeElement?.textContent).toBe("Mute");
    await press("Escape");
    expect(onExit).toHaveBeenCalledOnce();
  });

  it("Back wakes hidden controls then exits without restarting", async () => {
    await playing();
    await act(async () => { await vi.advanceTimersByTimeAsync(3501); });
    await press("Escape");
    expect(onExit).not.toHaveBeenCalled();
    await press("Escape");
    expect(onExit).toHaveBeenCalledOnce();
  });

  it("ignores held Select/Back repeats while allowing held arrows to seek", async () => {
    await playing();
    const post = vi.spyOn(frame.contentWindow!, "postMessage");
    await press("Enter", { repeat: true });
    await press("Escape", { repeat: true });
    expect(post).not.toHaveBeenCalled();
    expect(onExit).not.toHaveBeenCalled();
    await press("ArrowRight");
    await press("ArrowRight", { repeat: true });
    expect(post).toHaveBeenCalledWith({ type: "KF_CMD", cmd: "seek", value: 130 }, "https://keepfast.st");
  });

  it("keeps Retry and Back reachable after a native connection failure", async () => {
    await act(async () => {
      window.dispatchEvent(new CustomEvent("singtv:resourceerror", {
        detail: { url: frame.src, errorCode: -11, description: "net::ERR_SSL_PROTOCOL_ERROR" },
      }));
    });
    expect(nav.current()).toBe("player-retry");
    await press("Escape");
    expect(onExit).toHaveBeenCalledOnce();
  });

  it("Back and Select still work in the episode picker when sent to window", async () => {
    await act(async () => { root.unmount(); });
    root = createRoot(container);
    await act(async () => { root.render(<PlayerScreen target={{
      kind: "tv", item: { ...target.item, type: "series", totalSeasons: 1 },
    }} onExit={onExit} />); });
    expect(nav.current()).toBe("picker-s1-e1");
    await press("Enter");
    expect(container.querySelector("iframe")).not.toBeNull();
    await press("Escape");
    expect(onExit).toHaveBeenCalledOnce();
  });
});
