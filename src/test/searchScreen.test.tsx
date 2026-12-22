import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SearchScreen, SEARCH_DEBOUNCE_MS } from "../components/SearchScreen";
import { addRecent, loadRecents } from "../lib/searchRecents";
import { useDpad } from "../hooks/useDpad";
import { nav } from "../lib/spatialNav";
import { searchTitles } from "../lib/omdb";
import { platform } from "../lib/platform";
import type { SearchResultPage, Title } from "../lib/models";

vi.mock("../lib/omdb", () => ({ hasApiKey: () => true, searchTitles: vi.fn() }));
vi.mock("../lib/platform", () => ({ platform: { isAndroid: true, dismissKeyboard: vi.fn() } }));

const title: Title = { id: "omdb:tt0133093", imdbId: "tt0133093", title: "The Matrix", type: "movie",
  year: "1999", posterUrl: null, rating: null, runtime: null, genres: [], plot: null, director: null, cast: [] };
const page: SearchResultPage = { titles: [title], page: 1, totalResults: 1, hasMore: false };
let root: Root;
let container: HTMLDivElement;
const onSelect = vi.fn();
const onBack = vi.fn();

function Harness({ active = true }: { active?: boolean }) {
  useDpad({ enabled: active, onBack });
  return <SearchScreen active={active} onSelectTitle={onSelect} onBack={onBack} />;
}

async function press(key: string) {
  await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
}

async function click(label: string) {
  const button = Array.from(container.querySelectorAll("button")).find((item) =>
    item.getAttribute("aria-label") === label || item.textContent === label);
  expect(button, label).toBeTruthy();
  await act(async () => { button!.click(); });
}

beforeEach(async () => {
  vi.clearAllMocks();
  localStorage.clear();
  nav.forgetScreen("search");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.mocked(searchTitles).mockResolvedValue(page);
  await act(async () => { root.render(<Harness />); });
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  vi.useRealTimers();
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("TV search flow", () => {
  it("dismisses the keyboard on submit and Select opens the first result", async () => {
    expect(nav.current()).toBe("kb-a");
    await press("Enter");
    expect(container.querySelector("input")?.value).toBe("a");
    expect(container.querySelector("input")?.readOnly).toBe(true);
    await press("b");
    await click("Search");
    expect(searchTitles).toHaveBeenCalledWith("ab", 1, expect.any(AbortSignal), {});
    expect(platform.dismissKeyboard).toHaveBeenCalledOnce();
    expect(container.querySelector(".kb")).toBeNull();
    expect(nav.current()).toBe(`search-${title.id}`);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("The Matrix, 1999");
    await press("Enter");
    expect(onSelect).toHaveBeenCalledWith(title);
  });

  it("keeps Backspace as editing, Back closes entry, and a second Back leaves Search", async () => {
    await press("m");
    await press("x");
    await press("Backspace");
    expect(container.querySelector("input")?.value).toBe("m");
    await press("Escape");
    expect(container.querySelector(".kb")).toBeNull();
    expect(onBack).not.toHaveBeenCalled();
    expect(nav.current()).toBe("search-edit");
    await press("Escape");
    expect(onBack).toHaveBeenCalledOnce();
    await click("Edit search");
    expect(container.querySelector("input")?.value).toBe("m");
    expect(nav.current()).toBe("kb-a");
  });

  it("focuses Retry for failed requests and Edit search for no matches", async () => {
    vi.mocked(searchTitles).mockRejectedValueOnce({ kind: "network" });
    await press("m");
    await press("a");
    await click("Search");
    expect(nav.current()).toBe("search-retry");
    vi.mocked(searchTitles).mockResolvedValueOnce({ ...page, titles: [], totalResults: 0 });
    await click("Retry");
    expect(nav.current()).toBe("search-edit");
    expect(container.textContent).toContain("No matches");
  });

  it("does not steal focus when results resolve behind Details", async () => {
    let resolve!: (value: SearchResultPage) => void;
    vi.mocked(searchTitles).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    await press("m");
    await press("a");
    await click("Search");
    await act(async () => { root.render(<Harness active={false} />); });
    await act(async () => { nav.scopeScreen("details"); });
    await act(async () => { resolve(page); });
    expect(nav.activeScreen()).toBe("details");
    await act(async () => { root.render(<Harness />); });
    expect(nav.current()).toBe(`search-${title.id}`);
  });

  it("searches after two characters, debounces edits and keeps keyboard focus", async () => {
    vi.useFakeTimers();
    await press("m");
    await act(async () => { await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS + 1); });
    expect(searchTitles).not.toHaveBeenCalled();
    await press("a");
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    await press("t");
    await act(async () => { await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS - 1); });
    expect(searchTitles).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(searchTitles).toHaveBeenCalledOnce();
    expect(searchTitles).toHaveBeenCalledWith("mat", 1, expect.any(AbortSignal), {});
    expect(container.querySelector(".kb")).not.toBeNull();
    expect(nav.current()).toBe("kb-a");
    expect(container.textContent).toContain("The Matrix");
    // Partial live queries are not added to history unless selected/submitted.
    expect(loadRecents()).toEqual([]);
    await click("The Matrix, 1999");
    expect(loadRecents()).toEqual(["mat"]);
  });

  it("cancels stale responses and clears results below the two-character threshold", async () => {
    vi.useFakeTimers();
    let resolve!: (value: SearchResultPage) => void;
    vi.mocked(searchTitles).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    await press("m");
    await press("a");
    await act(async () => { await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS); });
    const signal = vi.mocked(searchTitles).mock.calls[0]![2]!;
    await press("Backspace");
    expect(signal.aborted).toBe(true);
    await act(async () => { resolve(page); await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS); });
    expect(container.querySelector(".result-grid")).toBeNull();
    expect(container.textContent).toContain("two characters");
    expect(searchTitles).toHaveBeenCalledOnce();
  });

  it("routes Down through all keyboard rows to Search and Select submits", async () => {
    await press("m");
    await press("a");
    for (const expected of ["kb-g", "kb-m", "kb-s", "kb-y", "kb-5", "kb-space", "search-submit"]) {
      await press("ArrowDown");
      expect(nav.current()).toBe(expected);
    }
    await press("Enter");
    expect(searchTitles).toHaveBeenCalledWith("ma", 1, expect.any(AbortSignal), {});
    expect(nav.current()).toBe(`search-${title.id}`);
  });

  it("routes Left to recent searches, Right back, and Select runs a recent query", async () => {
    await act(async () => { root.unmount(); });
    addRecent("matrix");
    addRecent("batman");
    root = createRoot(container);
    await act(async () => { root.render(<Harness />); });
    await press("ArrowLeft");
    expect(nav.current()).toBe("search-recent-0");
    await press("ArrowDown");
    expect(nav.current()).toBe("search-recent-1");
    await press("ArrowRight");
    expect(nav.current()).toBe("kb-a");
    await press("ArrowLeft");
    await press("Enter");
    expect(searchTitles).toHaveBeenCalledWith("batman", 1, expect.any(AbortSignal), {});
    expect(nav.current()).toBe(`search-${title.id}`);
  });

  it("cancels the pending live search on explicit submission", async () => {
    vi.useFakeTimers();
    await press("m");
    await press("a");
    await click("Search");
    await act(async () => { await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS + 1); });
    expect(searchTitles).toHaveBeenCalledOnce();
    expect(vi.mocked(searchTitles).mock.calls[0]![2]!.aborted).toBe(false);
    expect(nav.current()).toBe(`search-${title.id}`);
  });

  it("Back during the debounce still loads results instead of leaving a pending screen", async () => {
    vi.useFakeTimers();
    await press("m");
    await press("a");
    await press("Escape");
    await act(async () => { await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS + 1); });
    expect(searchTitles).toHaveBeenCalledOnce();
    expect(vi.mocked(searchTitles).mock.calls[0]![2]!.aborted).toBe(false);
    expect(container.querySelector(".kb")).toBeNull();
    expect(nav.current()).toBe(`search-${title.id}`);
  });

  it("prompts for more letters when a short query matches too many titles", async () => {
    vi.useFakeTimers();
    vi.mocked(searchTitles).mockRejectedValueOnce({ kind: "api", message: "Too many results." });
    await press("m");
    await press("a");
    await act(async () => { await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS); });
    expect(container.textContent).toContain("Keep typing");
    expect(container.textContent).not.toContain("Search unavailable");
    expect(nav.current()).toBe("kb-a");
  });
});
