import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HomeScreen } from "../components/HomeScreen";
import { upsertProgress, type ProgressRecord } from "../lib/progress";

vi.mock("../lib/omdb", () => ({ hasApiKey: () => true }));
let root: Root;
let container: HTMLDivElement;
const onResume = vi.fn();
const onOpenSearch = vi.fn();
const movie: ProgressRecord = { id: "omdb:tt0133093", title: "The Matrix", type: "movie",
  watched: 8160, duration: 8160, completed: true, last_updated: 10 };

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
  vi.unstubAllGlobals();
});
const render = async (active = true) => {
  await act(async () => { root.render(<HomeScreen active={active} onResume={onResume}
    onOpenSearch={onOpenSearch} onOpenSports={() => {}} onOpenSettings={() => {}} />); });
};

describe("Home watch history", () => {
  it("offers search when history is empty and never fetches featured titles", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    await render();
    expect(container.textContent).toContain("Your next watch starts here");
    expect(container.textContent).not.toContain("Featured");
    expect(fetchSpy).not.toHaveBeenCalled();
    const button = Array.from(container.querySelectorAll("button")).find((item) => item.textContent === "Find something to watch");
    await act(async () => { button!.click(); });
    expect(onOpenSearch).toHaveBeenCalledOnce();
  });

  it("includes completed titles, opens them for replay and refreshes after playback", async () => {
    upsertProgress(movie);
    await render();
    expect(container.textContent).toContain("Recently watched");
    expect(container.textContent).toContain("Watched");
    const button = container.querySelector<HTMLButtonElement>('[aria-label="Watch again The Matrix"]');
    await act(async () => { button!.click(); });
    expect(onResume).toHaveBeenCalledWith(movie);
    await render(false);
    upsertProgress({ ...movie, id: "omdb:tt1", title: "New watch", watched: 10, completed: false, last_updated: 20 });
    await render();
    expect(container.querySelector(".cw-card")?.textContent).toContain("New watch");
    expect(container.querySelector(".cw-card")?.textContent).toContain("Just started");
  });
});
