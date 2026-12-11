import { describe, it, expect, beforeEach } from "vitest";
import { loadProgress, upsertProgress, getProgress, continueWatching, fromMediaData, formatProgressLabel } from "../lib/progress";

beforeEach(() => {
  localStorage.clear();
});

describe("progress store", () => {
  it("persists and retrieves records", () => {
    upsertProgress({ id: "demo-matrix", type: "movie", title: "The Matrix", watched: 300, duration: 8160, last_updated: Date.now() });
    expect(getProgress("demo-matrix")?.watched).toBe(300);
    expect(loadProgress()).toHaveLength(1);
  });

  it("upserts by id without duplicating", () => {
    upsertProgress({ id: "x", type: "movie", title: "X", watched: 10, duration: 100, last_updated: 1 });
    upsertProgress({ id: "x", type: "movie", title: "X", watched: 20, duration: 100, last_updated: 2 });
    const all = loadProgress();
    expect(all).toHaveLength(1);
    expect(all[0]!.watched).toBe(20);
  });

  it("continueWatching filters barely-started and nearly-finished", () => {
    const now = Date.now();
    upsertProgress({ id: "a", type: "movie", title: "A", watched: 5, duration: 600, last_updated: now });
    upsertProgress({ id: "b", type: "movie", title: "B", watched: 300, duration: 600, last_updated: now });
    upsertProgress({ id: "c", type: "movie", title: "C", watched: 590, duration: 600, last_updated: now });
    const cw = continueWatching();
    expect(cw.map((r) => r.id)).toEqual(["b"]);
  });

  it("survives malformed storage", () => {
    localStorage.setItem("progress", "{not json");
    expect(loadProgress()).toEqual([]);
    localStorage.setItem("progress", JSON.stringify(["junk", { id: "ok" }]));
    expect(loadProgress().map((r) => r.id)).toEqual(["ok"]);
  });

  it("fromMediaData maps progress payloads", () => {
    const rec = fromMediaData({ progress: 120, duration: 600 }, "demo-matrix", "movie", "The Matrix");
    expect(rec?.watched).toBe(120);
    expect(rec?.duration).toBe(600);
    expect(fromMediaData({ progress: 0 }, "x", "movie", "X")).toBeNull();
    expect(fromMediaData(null, "x", "movie", "X")).toBeNull();
  });

  it("formatProgressLabel shows remaining or elapsed", () => {
    expect(formatProgressLabel({ id: "x", type: "movie", title: "X", watched: 120, duration: 600, last_updated: 0 })).toBe("8 min left");
    expect(formatProgressLabel({ id: "x", type: "movie", title: "X", watched: 900, duration: null, last_updated: 0 })).toBe("15 min in");
  });
});
