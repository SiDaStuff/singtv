import { describe, it, expect, beforeEach } from "vitest";
import {
  clearProgress,
  continueWatching,
  episodeBadge,
  getTitleProgress,
  loadProgress,
  removeProgress,
  upsertProgress,
  upsertProgressWithMeta,
} from "../lib/progress";

beforeEach(() => {
  localStorage.clear();
});

describe("title-level progress lookup", () => {
  it("returns the latest unfinished record across episodes", () => {
    upsertProgress({
      id: "omdb:tt0903747:s1e1",
      type: "series",
      title: "Breaking Bad",
      watched: 1000,
      duration: 3000,
      last_updated: 10,
      season: 1,
      episode: 1,
    });
    upsertProgress({
      id: "omdb:tt0903747:s1e2",
      type: "series",
      title: "Breaking Bad",
      watched: 500,
      duration: 3000,
      last_updated: 20,
      season: 1,
      episode: 2,
    });
    const latest = getTitleProgress("omdb:tt0903747");
    expect(latest?.id).toBe("omdb:tt0903747:s1e2");
    expect(episodeBadge(latest!)).toBe("S1E2");
  });

  it("ignores completed records and unrelated titles", () => {
    upsertProgress({
      id: "omdb:tt1:s1e1",
      type: "series",
      title: "A",
      watched: 3000,
      duration: 3000,
      last_updated: 10,
      completed: true,
    });
    upsertProgress({
      id: "omdb:tt2",
      type: "movie",
      title: "B",
      watched: 100,
      duration: 1000,
      last_updated: 20,
    });
    expect(getTitleProgress("omdb:tt1")).toBeUndefined();
    expect(getTitleProgress("omdb:tt2")?.title).toBe("B");
  });

  it("episodeBadge is null without both season and episode", () => {
    expect(
      episodeBadge({ id: "x", type: "movie", title: "X", watched: 1, duration: null, last_updated: 0 })
    ).toBeNull();
  });
});

describe("visibility, removal and clearing", () => {
  it("excludes completed items from Continue Watching", () => {
    upsertProgress({ id: "a", type: "movie", title: "A", watched: 300, duration: 600, last_updated: 1 });
    upsertProgress({ id: "b", type: "movie", title: "B", watched: 300, duration: 600, last_updated: 2 });
    upsertProgress({
      id: "b",
      type: "movie",
      title: "B",
      watched: 600,
      duration: 600,
      last_updated: 3,
      completed: true,
    });
    expect(continueWatching().map((r) => r.id)).toEqual(["a"]);
  });

  it("removes a single record and leaves others", () => {
    upsertProgress({ id: "a", type: "movie", title: "A", watched: 300, duration: 600, last_updated: 1 });
    upsertProgress({ id: "b", type: "movie", title: "B", watched: 300, duration: 600, last_updated: 2 });
    removeProgress("a");
    expect(loadProgress().map((r) => r.id)).toEqual(["b"]);
  });

  it("clears all progress", () => {
    upsertProgress({ id: "a", type: "movie", title: "A", watched: 300, duration: 600, last_updated: 1 });
    clearProgress();
    expect(loadProgress()).toEqual([]);
  });
});

describe("upsertProgressWithMeta", () => {
  it("preserves metadata when a later write omits it", () => {
    upsertProgressWithMeta({
      id: "omdb:tt0133093",
      type: "movie",
      title: "The Matrix",
      watched: 100,
      duration: 8160,
      last_updated: 1,
      posterUrl: "https://img/poster.jpg",
      year: "1999",
      tmdbId: 603,
    });
    upsertProgressWithMeta({
      id: "omdb:tt0133093",
      type: "movie",
      title: "The Matrix",
      watched: 200,
      duration: 8160,
      last_updated: 2,
      posterUrl: null,
    });
    const rec = loadProgress()[0]!;
    expect(rec.watched).toBe(200);
    expect(rec.posterUrl).toBe("https://img/poster.jpg");
    expect(rec.year).toBe("1999");
    expect(rec.tmdbId).toBe(603);
  });
});
