import { describe, it, expect, beforeEach } from "vitest";
import { addRecent, clearRecents, loadRecents, removeRecent } from "../lib/searchRecents";

beforeEach(() => {
  localStorage.clear();
});

describe("recent searches", () => {
  it("starts empty", () => {
    expect(loadRecents()).toEqual([]);
  });

  it("adds most recent first and dedupes case-insensitively", () => {
    addRecent("Matrix");
    addRecent("Dune");
    const list = addRecent("matrix", loadRecents());
    expect(list).toEqual(["matrix", "Dune"]);
  });

  it("ignores blank queries", () => {
    addRecent("   ");
    expect(loadRecents()).toEqual([]);
  });

  it("caps the list at the maximum", () => {
    for (let i = 1; i <= 10; i++) addRecent(`query ${i}`);
    const list = loadRecents();
    expect(list).toHaveLength(6);
    expect(list[0]).toBe("query 10");
  });

  it("removes one entry and clears all", () => {
    addRecent("A");
    addRecent("B");
    expect(removeRecent("B", loadRecents())).toEqual(["A"]);
    clearRecents();
    expect(loadRecents()).toEqual([]);
  });

  it("survives malformed storage", () => {
    localStorage.setItem("singtv:search-recents", "{not json");
    expect(loadRecents()).toEqual([]);
    localStorage.setItem("singtv:search-recents", JSON.stringify([1, "", "ok"]));
    expect(loadRecents()).toEqual(["ok"]);
  });
});
