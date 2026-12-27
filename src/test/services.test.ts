import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  buildServiceEmbedUrl,
  getActiveService,
  loadServiceConfig,
  saveServiceConfig,
  setActiveService,
  sendPlayerCommand,
  parseServicePlayerMessage,
  playerOrigins,
  VIDFAST_ORIGINS,
  __resetConfigForTests,
  DEFAULT_SERVICES,
  type PlayService,
} from "../lib/services";

const keepfast: PlayService = DEFAULT_SERVICES[0]!;
const vidfast: PlayService = DEFAULT_SERVICES[1]!;
const vidup = DEFAULT_SERVICES.find((s) => s.id === "vidup")!;

describe("service embed URL builders", () => {
  it("builds VidUp movies and episodes with only supported parameters", () => {
    const movie = new URL(buildServiceEmbedUrl(vidup, { kind: "movie", tmdbId: 603, imdbId: "tt0133093" },
      { t: 126.8, sub: "fr", color: "#0a84ff" }));
    expect(movie.origin + movie.pathname).toBe("https://vidup.cx/movie/603");
    expect(Object.fromEntries(movie.searchParams)).toEqual({ autoPlay: "true", startAt: "126", sub: "fr", theme: "0a84ff" });
    const episode = new URL(buildServiceEmbedUrl(vidup, { kind: "series", imdbId: "tt4052886", season: 1, episode: 5 },
      { autoplay: false, autonext: false }));
    expect(episode.pathname).toBe("/tv/tt4052886/1/5");
    expect(Object.fromEntries(episode.searchParams)).toEqual({ autoPlay: "false", autoNext: "false", nextButton: "true" });
    expect(() => buildServiceEmbedUrl(vidup, { kind: "series", tmdbId: 63174 })).toThrow(/season/);
  });

  it("keepfast movie with tmdb", () => {
    expect(buildServiceEmbedUrl(keepfast, { kind: "movie", tmdbId: 603 })).toBe(
      "https://keepfast.st/embed/movie/603"
    );
  });

  it("keepfast movie with imdb fallback", () => {
    expect(buildServiceEmbedUrl(keepfast, { kind: "movie", imdbId: "tt0133093" })).toBe(
      "https://keepfast.st/embed/movie?imdb=tt0133093"
    );
  });

  it("keepfast episode with tmdb", () => {
    expect(buildServiceEmbedUrl(keepfast, { kind: "series", tmdbId: 1396, season: 1, episode: 3 })).toBe(
      "https://keepfast.st/embed/tv/1396/1/3"
    );
  });

  it("keepfast episode with imdb fallback", () => {
    const url = new URL(buildServiceEmbedUrl(keepfast, { kind: "series", imdbId: "tt0903747", season: 2, episode: 5 }));
    expect(url.pathname.endsWith("/tv")).toBe(true);
    expect(url.searchParams.get("imdb")).toBe("tt0903747");
    expect(url.searchParams.get("season")).toBe("2");
    expect(url.searchParams.get("episode")).toBe("5");
  });

  it("vidfast movie uses imdb or tmdb id with autoPlay", () => {
    const url = new URL(buildServiceEmbedUrl(vidfast, { kind: "movie", tmdbId: 533535 }, { color: "83dfca" }));
    expect(url.origin).toBe("https://player.vidfast.vc");
    expect(url.pathname).toBe("/movie/533535");
    expect(url.searchParams.get("autoPlay")).toBe("true");
    expect(url.searchParams.get("theme")).toBe("83dfca");
    expect(url.searchParams.get("remote")).toBe("true");
    expect(url.searchParams.get("fullscreenBehavior")).toBe("external");
  });

  it("migrates saved VidFast aliases to the final player origin", () => {
    const saved = { ...vidfast, baseUrl: "https://vidfast.vc/" };
    expect(new URL(buildServiceEmbedUrl(saved, { kind: "movie", tmdbId: 603 })).origin).toBe("https://player.vidfast.vc");
  });

  it("vidfast episode includes season/episode and next-episode flags", () => {
    const url = new URL(buildServiceEmbedUrl(vidfast, { kind: "series", imdbId: "tt4052886", season: 1, episode: 5 }));
    expect(url.pathname).toBe("/tv/tt4052886/1/5");
    expect(url.searchParams.get("nextButton")).toBe("true");
    expect(url.searchParams.get("autoNext")).toBe("true");
  });

  it("vidfast resume time maps to startAt", () => {
    const url = new URL(buildServiceEmbedUrl(vidfast, { kind: "movie", tmdbId: 603 }, { t: 90 }));
    expect(url.searchParams.get("startAt")).toBe("90");
  });

  it("keepfast resume time maps to t", () => {
    const url = new URL(buildServiceEmbedUrl(keepfast, { kind: "movie", tmdbId: 603 }, { t: 90 }));
    expect(url.searchParams.get("t")).toBe("90");
  });

  it("throws when no id is available", () => {
    expect(() => buildServiceEmbedUrl(keepfast, { kind: "movie" })).toThrow();
    expect(() => buildServiceEmbedUrl(vidfast, { kind: "series", season: 1, episode: 1 })).toThrow();
  });

  it("vidfast tv without season/episode throws", () => {
    expect(() => buildServiceEmbedUrl(vidfast, { kind: "series", tmdbId: 1396 })).toThrow(/season/);
  });
});

describe("active service resolution", () => {
  it("returns the configured active service", () => {
    const cfg = { activeService: "vidfast", services: [keepfast, vidfast] };
    expect(getActiveService(cfg).id).toBe("vidfast");
  });

  it("falls back to the first service when active is missing", () => {
    const cfg = { activeService: "nope", services: [keepfast, vidfast] };
    expect(getActiveService(cfg).id).toBe("keepfast");
  });
});

describe("vidfast player protocol", () => {
  it("accepts messages from every documented vidfast origin", () => {
    expect(VIDFAST_ORIGINS).toContain("https://vidfast.vc");
    expect(VIDFAST_ORIGINS).toContain("https://vidfast.pro");
    expect(VIDFAST_ORIGINS).toContain("https://player.vidfast.vc");
    const origins = playerOrigins(vidfast);
    for (const o of VIDFAST_ORIGINS) expect(origins).toContain(o);
  });

  it("keepfast still filters to its own origin only", () => {
    expect(playerOrigins(keepfast)).toEqual(["https://keepfast.st"]);
  });

  it("sends vidfast command shapes (play/pause/seek/volume/mute)", () => {
    const post = vi.fn();
    const frame = { contentWindow: { postMessage: post } } as unknown as HTMLIFrameElement;
    sendPlayerCommand(vidfast, frame, "play");
    sendPlayerCommand(vidfast, frame, "play", 120); // play accepts no extra fields
    sendPlayerCommand(vidfast, frame, "pause");
    sendPlayerCommand(vidfast, frame, "seek", 42);
    sendPlayerCommand(vidfast, frame, "volume", 0.5);
    sendPlayerCommand(vidfast, frame, "mute", true);
    const payloads = post.mock.calls.map((c) => c[0]);
    expect(payloads.map(({ requestId: _id, ...payload }) => payload)).toEqual([
      { command: "play" },
      { command: "play" },
      { command: "pause" },
      { command: "seek", time: 42 },
      { command: "volume", level: 0.5 },
      { command: "mute", muted: true },
    ]);
    expect(new Set(payloads.map((p) => p.requestId)).size).toBe(6);
    for (const [payload, origin] of post.mock.calls) {
      expect(payload.requestId).toMatch(/^singtv-\d+$/);
      expect(origin).toBe("https://player.vidfast.vc");
    }
  });

  it("checks the final origin AND direct iframe window for VidFast messages", () => {
    const frame = document.createElement("iframe");
    frame.src = "https://player.vidfast.vc/movie/603";
    document.body.append(frame);
    const message = { type: "PLAYER_EVENT", data: { event: "volumechange", muted: true } };
    const event = (origin: string, source: MessageEventSource | null) => new MessageEvent("message", { origin, source, data: message });
    expect(parseServicePlayerMessage(vidfast, event("https://player.vidfast.vc", frame.contentWindow), frame)).toEqual(message);
    expect(parseServicePlayerMessage(vidfast, event("https://player.vidfast.vc", window), frame)).toBeNull();
    expect(parseServicePlayerMessage(vidfast, event("https://vidfast.vc", frame.contentWindow), frame)).toBeNull();
    expect(parseServicePlayerMessage(vidfast, event("https://untrusted.example", frame.contentWindow), frame)).toBeNull();
    frame.remove();
  });

  it("rejects malformed player payloads", () => {
    for (const data of [null, [], 42, "noise"]) {
      expect(parseServicePlayerMessage(vidfast, new MessageEvent("message", { origin: "https://player.vidfast.vc", data: { type: "PLAYER_EVENT", data } }))).toBeNull();
    }
  });

  it("keeps sending keepfast KF_CMD shape", () => {
    const post = vi.fn();
    const frame = { contentWindow: { postMessage: post } } as unknown as HTMLIFrameElement;
    sendPlayerCommand(keepfast, frame, "seek", 30);
    expect(post).toHaveBeenCalledWith({ type: "KF_CMD", cmd: "seek", value: 30 }, "https://keepfast.st");
  });

  it("rejects player messages with empty origin", () => {
    expect(parseServicePlayerMessage(keepfast, { origin: "", data: { type: "PLAYER_EVENT", data: { event: "play" } } } as MessageEvent)).toBeNull();
  });
});

describe("local settings persistence", () => {
  beforeEach(() => {
    __resetConfigForTests();
    localStorage.clear();
  });

  it("returns built-in defaults when nothing is stored", () => {
    const cfg = loadServiceConfig();
    expect(cfg.services.length).toBeGreaterThanOrEqual(2);
    expect(cfg.services.some((s) => s.id === "keepfast")).toBe(true);
  });

  it("persists and reloads the active service across loads", () => {
    saveServiceConfig({ activeService: "vidfast", services: [keepfast, vidfast] });
    __resetConfigForTests(); // simulate a fresh app launch
    const cfg = loadServiceConfig();
    expect(cfg.activeService).toBe("vidfast");
    expect(getActiveService(cfg).id).toBe("vidfast");
    expect(cfg.services).toContainEqual(vidup);
    setActiveService("vidup");
    __resetConfigForTests();
    expect(getActiveService().name).toBe("VidUp");
    expect(loadServiceConfig().services.filter((s) => s.id === "vidup")).toHaveLength(1);
  });

  it("setActiveService switches and persists", () => {
    saveServiceConfig({ activeService: "keepfast", services: [keepfast, vidfast] });
    setActiveService("vidfast");
    __resetConfigForTests();
    expect(loadServiceConfig().activeService).toBe("vidfast");
  });

  it("setActiveService ignores unknown ids", () => {
    saveServiceConfig({ activeService: "keepfast", services: [keepfast, vidfast] });
    setActiveService("nope");
    expect(loadServiceConfig().activeService).toBe("keepfast");
  });

  it("survives malformed stored config", () => {
    localStorage.setItem("singtv:service-config", "{bad json");
    const cfg = loadServiceConfig();
    expect(cfg.services.length).toBeGreaterThanOrEqual(2);
  });
});
