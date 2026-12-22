import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SearchScreen } from "../components/SearchScreen";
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
    await click("Search");
    expect(searchTitles).toHaveBeenCalledWith("a", 1, expect.any(AbortSignal), {});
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
    await click("Search");
    await act(async () => { root.render(<Harness active={false} />); });
    await act(async () => { nav.scopeScreen("details"); });
    await act(async () => { resolve(page); });
    expect(nav.activeScreen()).toBe("details");
    await act(async () => { root.render(<Harness />); });
    expect(nav.current()).toBe(`search-${title.id}`);
  });
});
