import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SportsScreen } from "../components/SportsScreen";
import { useDpad } from "../hooks/useDpad";
import { nav } from "../lib/spatialNav";

let container: HTMLDivElement;
let root: Root;
const onBack = vi.fn();

function Harness() {
  useDpad({ onBack });
  return <SportsScreen onBack={onBack} />;
}
async function press(key: string) {
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}
beforeEach(async () => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  localStorage.clear();
  nav.forgetScreen("sports");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ streams: [{
    name: "Test match", category: "soccer", stream_key: "test-match",
    iframe: "https://streamfree.top/embed/soccer/test-match", additional_sources: [],
  }] }) }));
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => { root.render(<Harness />); });
  const watch = container.querySelector<HTMLButtonElement>('[aria-label="Watch Test match"]');
  expect(watch).not.toBeNull();
  await act(async () => { watch!.click(); });
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("sports remote ownership", () => {
  it("keeps remote focus on the overlay when the provider takes focus", async () => {
    expect(nav.current()).toBe("sports-player-back");
    await press("ArrowRight");
    expect(nav.current()).toBe("sports-player-fullscreen");
    await act(async () => { container.querySelector("iframe")!.focus(); });
    expect(nav.current()).toBe("sports-player-fullscreen");
    expect(document.activeElement?.textContent).toBe("Fullscreen");
    await act(async () => { window.dispatchEvent(new CustomEvent("singtv:fullscreenexit")); });
    expect(nav.current()).toBe("sports-player-fullscreen");
  });
  it("handles a key once and Back leaves the stream before leaving Sports", async () => {
    await press("Escape");
    expect(container.querySelector(".sports-player-fullscreen")).toBeNull();
    expect(onBack).not.toHaveBeenCalled();
    await press("Escape");
    expect(onBack).toHaveBeenCalledOnce();
  });
});
