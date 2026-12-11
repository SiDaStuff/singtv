import { describe, it, expect } from "vitest";
import { seasonCount, episodeLabel } from "../components/PlayerScreen";
import { progressKey, continueLabel } from "../lib/progress";
import { buildEmbedUrl } from "../lib/embed";
import type { EpisodeInfo } from "../lib/omdb";

describe("season count logic", () => {
  it("uses OMDb totalSeasons when valid", () => {
    expect(seasonCount(5)).toBe(5);
    expect(seasonCount(1)).toBe(1);
    expect(seasonCount(12)).toBe(12);
  });

  it("falls back to 1 for missing or invalid values", () => {
    expect(seasonCount(null)).toBe(1);
    expect(seasonCount(undefined)).toBe(1);
    expect(seasonCount(0)).toBe(1);
    expect(seasonCount(-3)).toBe(1);
    expect(seasonCount(2.9)).toBe(2);
  });
});

describe("episode labels", () => {
  it("uses the OMDb title when present", () => {
    const ep: EpisodeInfo = { episode: 3, title: "…And the Bag's in the River", imdbId: "tt123" };
    expect(episodeLabel(ep)).toBe("…And the Bag's in the River");
  });

  it("falls back to 'Episode N' when the title is missing", () => {
    expect(episodeLabel({ episode: 7, title: null, imdbId: null })).toBe("Episode 7");
    expect(episodeLabel({ episode: 7, title: "", imdbId: null })).toBe("Episode 7");
  });
});

describe("per-episode progress keying", () => {
  it("keys movies by item id only", () => {
    expect(progressKey("omdb:tt0133093")).toBe("omdb:tt0133093");
    expect(progressKey("demo-matrix", undefined, undefined)).toBe("demo-matrix");
  });

  it("keys series per-episode", () => {
    expect(progressKey("omdb:tt0903747", 1, 3)).toBe("omdb:tt0903747:s1e3");
    expect(progressKey("demo-breakingbad", 2, 11)).toBe("demo-breakingbad:s2e11");
  });

  it("produces distinct keys for different episodes of one show", () => {
    const a = progressKey("omdb:tt0903747", 1, 1);
    const b = progressKey("omdb:tt0903747", 1, 2);
    const c = progressKey("omdb:tt0903747", 2, 1);
    expect(new Set([a, b, c]).size).toBe(3);
  });
});

describe("continue-watching labels", () => {
  it("labels series episodes as Show-style S{n}E{n} — time", () => {
    expect(
      continueLabel({ id: "x:s1e3", type: "series", title: "Breaking Bad", watched: 1200, duration: 3000, last_updated: 0, season: 1, episode: 3 })
    ).toBe("S1E3 — 30 min left");
  });

  it("labels movies with time only", () => {
    expect(
      continueLabel({ id: "x", type: "movie", title: "The Matrix", watched: 900, duration: null, last_updated: 0 })
    ).toBe("15 min in");
  });

  it("series without episode numbers fall back to time only", () => {
    expect(
      continueLabel({ id: "x", type: "series", title: "Show", watched: 300, duration: 600, last_updated: 0 })
    ).toBe("5 min left");
  });
});

describe("episode embed URLs", () => {
  it("builds each season/episode exactly", () => {
    expect(buildEmbedUrl({ kind: "series", tmdbId: 1396, season: 1, episode: 1 })).toBe("https://keepfast.st/embed/tv/1396/1/1");
    expect(buildEmbedUrl({ kind: "series", tmdbId: 1396, season: 5, episode: 14 })).toBe("https://keepfast.st/embed/tv/1396/5/14");
  });

  it("imdb fallback carries the chosen season/episode", () => {
    const url = new URL(buildEmbedUrl({ kind: "series", imdbId: "tt0903747", season: 3, episode: 7 }));
    expect(url.searchParams.get("season")).toBe("3");
    expect(url.searchParams.get("episode")).toBe("7");
    expect(url.searchParams.get("imdb")).toBe("tt0903747");
  });
});
