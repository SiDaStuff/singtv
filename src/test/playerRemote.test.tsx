import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlayerScreen, type PlayTarget } from "../components/PlayerScreen";
import { nav } from "../lib/spatialNav";
import { __resetConfigForTests, saveServiceConfig, DEFAULT_SERVICES } from "../lib/services";
import { getSeasonEpisodes } from "../lib/omdb";
import { loadProgress, getProgress } from "../lib/progress";
import { savePrefs, __resetPrefsForTests } from "../lib/prefs";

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
  __resetPrefsForTests();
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

describe("VidUp playback", () => {
  const show: PlayTarget = { kind: "tv", season: 1, episode: 1, item: {
    ...target.item, type: "series", id: "omdb:tt4052886", imdbId: "tt4052886", tmdbId: 63174, totalSeasons: 2,
  } };
  const movie = { event: "play", mediaType: "movie", tmdbId: 603, currentTime: 120, duration: 7200, playing: true, muted: true };
  const episode = { ...movie, mediaType: "tv", tmdbId: 63174, season: 1, episode: 1 };
  async function mount(playTarget = target) {
    await act(async () => { root.unmount(); });
    saveServiceConfig({ activeService: "vidup", services: DEFAULT_SERVICES });
    root = createRoot(container);
    await act(async () => { root.render(<PlayerScreen target={playTarget} onExit={onExit} />); });
    frame = container.querySelector("iframe")!;
  }
  async function emit(data: object, type = "PLAYER_EVENT", origin = "https://vidup.cx", source = frame.contentWindow) {
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", { origin, source, data: { type, data } }));
    });
  }

  it("routes Select to the built-in controls and restores SingTV focus on Back", async () => {
    await mount();
    const post = vi.spyOn(frame.contentWindow!, "postMessage");
    await emit(movie);
    expect(container.textContent).toContain("Playing · Muted");
    expect(nav.current()).toBe("player-native-controls");
    await press("Enter");
    expect(document.activeElement).toBe(frame);
    expect(container.querySelector(".player-embed-return")?.textContent).toContain("VidUp");
    await press("Escape");
    expect(document.activeElement?.textContent).toBe("Player controls");
    expect(post).not.toHaveBeenCalled();
    await press("Escape");
    expect(onExit).toHaveBeenCalledOnce();
  });

  it("ignores unrelated frames, origins, titles and invalid timestamps", async () => {
    await mount();
    await emit(movie, "PLAYER_EVENT", "https://vidup.cx.example");
    await emit(movie, "PLAYER_EVENT", "https://vidup.cx", window);
    await emit({ ...movie, tmdbId: 42 });
    await emit({ ...movie, currentTime: Infinity });
    await emit(episode);
    expect(loadProgress()).toEqual([]);
  });

  it("returns the remote to Retry after a connection error in the embedded controls", async () => {
    await mount();
    await emit(movie);
    await press("Enter");
    expect(document.activeElement).toBe(frame);
    await act(async () => {
      window.dispatchEvent(new CustomEvent("singtv:resourceerror", {
        detail: { url: frame.src, errorCode: -11, description: "net::ERR_SSL_PROTOCOL_ERROR" },
      }));
    });
    expect(container.textContent).toContain("Secure connection failed");
    expect(container.querySelector(".player-screen")?.getAttribute("data-embed-controls")).toBe("false");
    expect(nav.current()).toBe("player-retry");
    expect(container.textContent).toContain("Try KeepFast");
    expect(container.textContent).toContain("Try VidFast");
    await press("Enter");
    expect(container.querySelector("iframe")).not.toBe(frame);
    expect(nav.current()).toBe("player-native-controls");
  });

  it("resolves IMDb playback, flushes seeks and pauses, then resumes at the saved time", async () => {
    const imdb = { ...target, item: { ...target.item, tmdbId: null } };
    await mount(imdb);
    expect(new URL(frame.src).pathname).toBe("/movie/tt0133093");
    await emit(movie);
    await emit({ ...movie, event: "timeupdate", currentTime: 121 });
    await emit({ ...movie, event: "seeked", currentTime: 230 });
    expect(getProgress(target.item.id)).toMatchObject({ watched: 230, tmdbId: 603 });
    await emit({ m603: { id: 603, type: "movie", last_updated: Date.now() - 1000,
      progress: { watched: 119, duration: 7200 } } }, "MEDIA_DATA");
    await act(async () => { await vi.advanceTimersByTimeAsync(8001); });
    expect(getProgress(target.item.id)?.watched).toBe(230);
    await emit({ ...movie, event: "pause", currentTime: 233.8 });
    await mount(imdb);
    expect(new URL(frame.src).searchParams.get("startAt")).toBe("233");
    await emit({ ...movie, event: "ended", currentTime: 7200 });
    await emit({ m603: { id: 603, type: "movie", progress: { watched: 300, duration: 7200 } } }, "MEDIA_DATA");
    await emit({ ...movie, event: "pause" });
    expect(getProgress(target.item.id)?.completed).toBe(true);
  });

  it("imports only the matching movie or episode from a library snapshot", async () => {
    const library = {
      m603: { id: 603, type: "movie", progress: { watched: 90.5, duration: 7200 } },
      t63174: { id: 63174, type: "tv", progress: { watched: 909, duration: 1300 },
        last_season_watched: 1, last_episode_watched: 2, show_progress: {
          s1e1: { season: 1, episode: 1, progress: { watched: 237.6, duration: 2300 } },
        } },
    };
    await mount();
    await emit(library, "MEDIA_DATA");
    expect(loadProgress()).toHaveLength(1);
    expect(getProgress(target.item.id)?.watched).toBe(90.5);
    await mount(show);
    await emit({ ...episode, episode: 2 });
    await emit(library, "MEDIA_DATA");
    expect(getProgress(show.item.id + ":s1e1")).toMatchObject({ watched: 237.6, duration: 2300 });
    expect(loadProgress()).toHaveLength(2);
  });

  it("advances once across seasons and ignores late messages from the previous iframe", async () => {
    await mount(show);
    const old = frame.contentWindow;
    expect(new URL(frame.src).searchParams.get("autoNext")).toBe("false");
    await emit({ ...episode, event: "ended" });
    expect(getProgress(show.item.id + ":s1e1")?.completed).toBe(true);
    frame = container.querySelector("iframe")!;
    expect(new URL(frame.src).pathname).toBe("/tv/63174/2/1");
    await emit(episode, "PLAYER_EVENT", "https://vidup.cx", old);
    expect(loadProgress()).toHaveLength(1);
  });

  it("respects disabled autoplay and keeps the next episode accessible", async () => {
    savePrefs({ autoplayNext: false });
    await mount(show);
    await emit({ ...episode, event: "ended" });
    expect(container.querySelector("iframe")).toBe(frame);
    await press("ArrowRight");
    expect(nav.current()).toBe("player-next");
    await press("Enter");
    expect(new URL(container.querySelector("iframe")!.src).pathname).toBe("/tv/63174/2/1");
  });
});

describe("VidFast controls", () => {
  const origin = "https://player.vidfast.vc";
  let post: ReturnType<typeof vi.spyOn>;

  async function report(data: Record<string, unknown>, source: MessageEventSource | null = frame.contentWindow) {
    await act(async () => {
      const playerId = new URL(frame.src).searchParams.get("playerId");
      window.dispatchEvent(new MessageEvent("message", { origin, source, data: { type: "PLAYER_EVENT", data: { playerId, ...data } } }));
    });
  }
  function lastRequest(command: string): { command: string; requestId: string; time?: number; muted?: boolean } {
    const requests = post.mock.calls.map(([payload]) => payload as { command: string; requestId: string; time?: number; muted?: boolean });
    const matching = requests.filter((p) => p.command === command);
    return matching[matching.length - 1]!;
  }
  function requestsFor(command: string) {
    return post.mock.calls.filter(([payload]) => (payload as { command?: string }).command === command);
  }

  beforeEach(async () => {
    await act(async () => { root.unmount(); });
    // Existing installs still have this alias in localStorage.
    saveServiceConfig({ activeService: "vidfast", services: DEFAULT_SERVICES.map((s) => s.id === "vidfast" ? { ...s, baseUrl: "https://vidfast.vc/" } : s) });
    root = createRoot(container);
    await act(async () => { root.render(<PlayerScreen target={target} onExit={onExit} />); });
    frame = container.querySelector("iframe")!;
    post = vi.spyOn(frame.contentWindow!, "postMessage");
    await report({ event: "ready", stage: "bridge", ready: false, controlState: "ready" });
    await act(async () => { frame.dispatchEvent(new Event("load")); });
    await report({ event: "playerstatus", playing: true, muted: false, currentTime: 120, duration: 7200, ready: true, controlState: "playing" });
  });

  it("uses the final player URL and only requests initial status (no polling)", async () => {
    expect(new URL(frame.src).origin).toBe(origin);
    expect(frame.getAttribute("referrerpolicy")).toBe("strict-origin-when-cross-origin");
    expect(lastRequest("getStatus").requestId).toBeTruthy();
    expect(post).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("waits for command acknowledgement before changing Play/Pause", async () => {
    await press("Enter");
    const pause = lastRequest("pause");
    expect(post).toHaveBeenLastCalledWith(pause, origin);
    expect(document.activeElement?.textContent).toBe("Pause");
    await report({ event: "commandresult", ...pause, ok: true, playing: false });
    expect(document.activeElement?.textContent).toBe("Play");
    await press("Enter");
    const play = lastRequest("play");
    await report({ event: "commandresult", ...play, ok: true, playing: true });
    expect(document.activeElement?.textContent).toBe("Pause");
    await act(async () => { await vi.advanceTimersByTimeAsync(11000); });
    expect(container.querySelector(".player-control-notice")).toBeNull();
  });

  it("accumulates repeated seeking from the latest target and ignores stale replies", async () => {
    await press("ArrowRight");
    await press("ArrowRight");
    const first = lastRequest("seek");
    expect(first.time).toBe(130);
    await press("ArrowRight", { repeat: true });
    const second = lastRequest("seek");
    expect(second.time).toBe(140);
    expect(container.querySelector(".scrubber-times")?.textContent).toContain("2:00");
    await report({ event: "commandresult", ...first, ok: true, currentTime: 130 });
    expect(container.querySelector(".scrubber-times")?.textContent).toContain("2:00");
    await report({ event: "commandresult", ...second, ok: true, currentTime: 140 });
    expect(container.querySelector(".scrubber-times")?.textContent).toContain("2:20");
  });

  it("updates mute from successful replies and real volumechange snapshots", async () => {
    await act(async () => { nav.focus("player-mute"); });
    await press("Enter");
    const mute = lastRequest("mute");
    expect(mute.muted).toBe(true);
    expect(document.activeElement?.textContent).toBe("Mute");
    await report({ event: "commandresult", ...mute, ok: true, muted: true, volume: 1 });
    expect(document.activeElement?.textContent).toBe("Unmute");
    await press("Enter");
    expect(lastRequest("mute").muted).toBe(false);
    await report({ event: "commandresult", ...lastRequest("mute"), ok: true, muted: false });
    expect(document.activeElement?.textContent).toBe("Mute");
    await report({ event: "volumechange", muted: true, volume: 0 });
    expect(document.activeElement?.textContent).toBe("Unmute");
  });

  it("restores the last audible volume when Unmute is pressed at zero volume", async () => {
    await report({ event: "volumechange", muted: false, volume: 0.6 });
    await report({ event: "volumechange", muted: false, volume: 0 });
    await act(async () => { nav.focus("player-mute"); });
    expect(document.activeElement?.textContent).toBe("Unmute");
    await press("Enter");
    expect(lastRequest("mute").muted).toBe(false);
    expect(post).toHaveBeenLastCalledWith(expect.objectContaining({ command: "volume", level: 0.6 }), origin);
  });

  it("supports the dedicated remote play, pause, fast-forward and rewind keys", async () => {
    for (const [event, command, time] of [
      ["singtv:mediapause", "pause", undefined],
      ["singtv:mediaplay", "play", undefined],
      ["singtv:mediaforward", "seek", 130],
      ["singtv:mediarewind", "seek", 120],
    ] as const) {
      await act(async () => { window.dispatchEvent(new CustomEvent(event)); });
      expect(lastRequest(command).command).toBe(command);
      expect(lastRequest(command).time).toBe(time);
      const request = lastRequest(command);
      await report({ event: "commandresult", ...request, ok: true,
        ...(command === "seek" ? { currentTime: time } : { playing: command === "play" }) });
    }
  });

  it("automatically hands the remote to the player on denial without replaying the rejected action", async () => {
    await press("Enter");
    await report({ event: "commandresult", ...lastRequest("pause"), ok: false, code: "unauthorized" });
    expect(container.querySelector(".player-embed-return")?.textContent).toContain("rejected app controls (unauthorized)");
    expect(container.querySelector(".player-screen")?.getAttribute("data-embed-controls")).toBe("true");
    expect(document.activeElement).toBe(frame);
    await press("Escape");
    expect(onExit).not.toHaveBeenCalled();
    await act(async () => { nav.focus("player-playpause"); });
    const count = post.mock.calls.length;
    await press("Enter");
    expect(post).toHaveBeenCalledTimes(count);
    expect(document.activeElement).toBe(frame);
    // A status response does not grant authorization.
    await report({ event: "playerstatus", ready: true, controlState: "playing", playing: true });
    await press("Escape");
    await act(async () => { nav.focus("player-playpause"); });
    await press("Enter");
    expect(post).toHaveBeenCalledTimes(count);
    await press("Escape");
    expect(container.textContent).toContain("Pause");
    await act(async () => { await vi.advanceTimersByTimeAsync(11000); });
    expect(container.querySelector(".player-control-notice")?.textContent).toContain("rejected app controls (unauthorized)");
  });

  it("lets the iframe receive input only in explicit player-controls mode, and Back always returns", async () => {
    await act(async () => { nav.focus("player-native-controls"); });
    await press("Enter");
    expect(container.querySelector(".player-screen")?.getAttribute("data-embed-controls")).toBe("true");
    expect(document.activeElement).toBe(frame);
    await act(async () => { await vi.advanceTimersByTimeAsync(501); });
    expect(document.activeElement).toBe(frame);
    expect((await press("ArrowRight")).defaultPrevented).toBe(false);
    await press("Escape");
    expect(onExit).not.toHaveBeenCalled();
    expect(container.querySelector(".player-screen")?.getAttribute("data-embed-controls")).toBe("false");
    expect(document.activeElement).not.toBe(frame);
    await press("Escape");
    expect(onExit).toHaveBeenCalledOnce();
  });

  it("ignores forged events and reports unacknowledged commands without retrying or exiting playback", async () => {
    await report({ event: "pause", playing: false }, window);
    expect(document.activeElement?.textContent).toBe("Pause");
    await press("Enter");
    const count = post.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(10001); });
    expect(container.querySelector(".player-embed-return")?.textContent).toContain("did not confirm");
    expect(document.activeElement).toBe(frame);
    expect(post).toHaveBeenCalledTimes(count);
    expect(container.querySelector("iframe")).toBe(frame);
    expect(container.textContent).not.toContain("Player failed to load");
  });

  it("stops restricted commands during prompts and resumes after a real controlstatechange", async () => {
    await report({ event: "controlstatechange", ready: true, controlState: "interaction_required" });
    const count = post.mock.calls.length;
    await press("Enter");
    expect(post).toHaveBeenCalledTimes(count);
    await report({ event: "controlstatechange", ready: true, controlState: "paused", playing: false });
    expect(post).toHaveBeenCalledTimes(count + 1);
    expect(lastRequest("getStatus")).toBeTruthy();
    await press("Escape");
    await act(async () => { nav.focus("player-playpause"); });
    await press("Enter");
    expect(lastRequest("play")).toBeTruthy();
  });

  it("does not send duplicate transport or mute commands while waiting for a reply", async () => {
    await press("Enter");
    await press("Enter");
    await act(async () => { window.dispatchEvent(new CustomEvent("singtv:mediaplay")); });
    expect(requestsFor("pause")).toHaveLength(1);
    expect(requestsFor("play")).toHaveLength(0);
    await act(async () => { nav.focus("player-mute"); });
    await press("Enter");
    await press("Enter");
    expect(requestsFor("mute")).toHaveLength(1);
  });

  it("accepts actual pause, mute and seek events without requiring commandresult packets", async () => {
    await press("Enter");
    await act(async () => { nav.focus("player-mute"); });
    await press("Enter");
    await act(async () => { nav.focus("player-scrubber"); });
    await press("ArrowRight");
    await report({ event: "pause", playing: false, currentTime: 120 });
    await report({ event: "volumechange", muted: true, volume: 1 });
    await report({ event: "seeked", currentTime: 130 });
    await act(async () => { await vi.advanceTimersByTimeAsync(10001); });
    expect(container.querySelector(".player-screen")?.getAttribute("data-embed-controls")).toBe("false");
    expect(container.querySelector(".player-control-notice")).toBeNull();
    expect(container.textContent).toContain("Play");
    expect(container.textContent).toContain("Unmute");
    expect(container.querySelector(".scrubber-times")?.textContent).toContain("2:10");
  });

  it("accepts audio snapshots confirming zero-volume unmute without a false fallback", async () => {
    await report({ event: "volumechange", muted: true, volume: 0 });
    await act(async () => { nav.focus("player-mute"); });
    await press("Enter");
    await report({ event: "volumechange", muted: false, volume: 1 });
    await act(async () => { await vi.advanceTimersByTimeAsync(10001); });
    expect(container.querySelector(".player-screen")?.getAttribute("data-embed-controls")).toBe("false");
    expect(container.querySelector(".player-control-notice")).toBeNull();
  });

  it.each(["controls_disabled", "suspended", "authorization_unavailable", "mute_failed", "rate_limited", "autoplay_blocked"])(
    "uses built-in controls after %s and clears all pending timeouts", async (code) => {
      await press("Enter");
      await act(async () => { nav.focus("player-mute"); });
      await press("Enter");
      await report({ event: "commandresult", ...lastRequest("mute"), ok: false, code });
      const count = post.mock.calls.length;
      const banner = container.querySelector(".player-embed-return")?.textContent;
      expect(banner).toContain(code);
      expect(document.activeElement).toBe(frame);
      await act(async () => { await vi.advanceTimersByTimeAsync(11000); });
      expect(container.querySelector(".player-embed-return")?.textContent).toBe(banner);
      expect(post).toHaveBeenCalledTimes(count);
      await press("Escape");
      expect(onExit).not.toHaveBeenCalled();
      expect(container.querySelector(".player-screen")?.getAttribute("data-embed-controls")).toBe("false");
      await act(async () => { nav.focus("player-mute"); });
      expect(document.activeElement?.textContent).toBe("Mute");
      await press("Enter");
      expect(post).toHaveBeenCalledTimes(count);
      expect(document.activeElement).toBe(frame);
    });

  it("does not steal focus back to the player on repeated prompt snapshots after Back", async () => {
    await report({ event: "controlstatechange", ready: true, controlState: "ad_pending" });
    expect(document.activeElement).toBe(frame);
    await press("Escape");
    await report({ event: "playerstatus", ready: true, controlState: "ad_pending" });
    expect(document.activeElement).not.toBe(frame);
    await press("Escape");
    expect(onExit).toHaveBeenCalledOnce();
  });

  it("waits for media readiness even after the iframe and bridge have loaded", async () => {
    await report({ event: "ready", stage: "bridge", ready: false, controlState: "ready" });
    const count = post.mock.calls.length;
    await press("Enter");
    expect(post).toHaveBeenCalledTimes(count);
    expect(container.querySelector(".player-control-notice")?.textContent).toContain("loading media");
    await report({ event: "ready", stage: "media", ready: true, controlState: "paused", playing: false });
    await press("Enter");
    expect(lastRequest("play")).toBeTruthy();
  });

  it("uses the iframe playerId on commands and ignores replies for a different instance", async () => {
    const playerId = new URL(frame.src).searchParams.get("playerId");
    expect(playerId).toBeTruthy();
    await press("Enter");
    const pause = lastRequest("pause");
    expect(pause).toMatchObject({ playerId });
    await report({ event: "commandresult", ...pause, playerId: "earlier-iframe", ok: true, playing: false });
    expect(document.activeElement?.textContent).toBe("Pause");
    await report({ event: "commandresult", ...pause, ok: true, playing: false });
    expect(document.activeElement?.textContent).toBe("Play");
  });

  it("registers the listener before assigning src, catching an immediate ready message", async () => {
    await act(async () => { root.unmount(); });
    const setter = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "src")!.set!;
    vi.spyOn(HTMLIFrameElement.prototype, "src", "set").mockImplementation(function (this: HTMLIFrameElement, value: string) {
      setter.call(this, value);
      const playerId = new URL(value).searchParams.get("playerId");
      window.dispatchEvent(new MessageEvent("message", { origin, source: this.contentWindow,
        data: { type: "PLAYER_EVENT", data: { playerId, event: "ready", stage: "media", ready: true,
          controlState: "playing", playing: true, currentTime: 17, duration: 7200 } } }));
    });
    root = createRoot(container);
    await act(async () => { root.render(<PlayerScreen target={target} onExit={onExit} />); });
    frame = container.querySelector("iframe")!;
    expect(container.textContent).toContain("Pause");
    expect(container.querySelector(".scrubber-times")?.textContent).toContain("0:17");
  });
});
