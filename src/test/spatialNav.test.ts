import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { nav } from "../lib/spatialNav";

// jsdom doesn't do real layout; mock getBoundingClientRect per element using
// data attributes (data-x, data-y, data-w, data-h).
function mockRects() {
  const orig = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = function () {
    const x = Number(this.getAttribute("data-x") ?? 0);
    const y = Number(this.getAttribute("data-y") ?? 0);
    const w = Number(this.getAttribute("data-w") ?? 100);
    const h = Number(this.getAttribute("data-h") ?? 40);
    return {
      x,
      y,
      top: y,
      left: x,
      right: x + w,
      bottom: y + h,
      width: w,
      height: h,
      toJSON: () => ({}),
    } as DOMRect;
  };
  return () => {
    HTMLElement.prototype.getBoundingClientRect = orig;
  };
}

function makeItem(id: string, screen: string, x: number, y: number, w = 100, h = 40, group?: string): HTMLElement {
  const el = document.createElement("button");
  el.setAttribute("data-x", String(x));
  el.setAttribute("data-y", String(y));
  el.setAttribute("data-w", String(w));
  el.setAttribute("data-h", String(h));
  document.body.appendChild(el);
  nav.register({ id, el, screen, group });
  return el;
}

describe("spatial navigation", () => {
  let restoreRects: (() => void) | undefined;

  beforeEach(() => {
    restoreRects = mockRects();
    // Disconnect elements registered by earlier tests (stale registrations
    // are skipped by the engine via isConnected).
    document.body.innerHTML = "";
    nav.resetHistory();
    // clear scope by scoping to a screen then re-registering per test
    nav.scopeScreen("__none__");
  });

  afterEach(() => {
    restoreRects?.();
  });

  it("moves right to the nearest item on the same row", () => {
    nav.scopeScreen("screen");
    makeItem("a", "screen", 0, 0);
    makeItem("b", "screen", 200, 0);
    makeItem("c", "screen", 400, 0);
    nav.focus("a", { pushHistory: false });
    expect(nav.move("right")).toBe(true);
    expect(nav.current()).toBe("b");
  });

  it("moves down to the item in the next row preferring alignment", () => {
    nav.scopeScreen("screen");
    makeItem("a", "screen", 0, 0);
    makeItem("b", "screen", 200, 0);
    makeItem("d", "screen", 200, 100);
    nav.focus("a", { pushHistory: false });
    nav.move("right"); // -> b
    nav.move("down");
    expect(nav.current()).toBe("d");
  });

  it("does not move past the edge of a row", () => {
    nav.scopeScreen("screen");
    makeItem("a", "screen", 0, 0);
    makeItem("b", "screen", 200, 0);
    nav.focus("b", { pushHistory: false });
    expect(nav.move("right")).toBe(false);
    expect(nav.current()).toBe("b");
  });

  it("keeps movement within the scoped screen", () => {
    makeItem("home-1", "home", 0, 0);
    makeItem("search-1", "search", 0, 100);
    nav.scopeScreen("home");
    nav.focus("home-1", { pushHistory: false });
    nav.move("down"); // search-1 is out of scope
    expect(nav.current()).toBe("home-1");
  });

  it("follows explicit keyboard routes across groups and respects deliberate edges", () => {
    nav.scopeScreen("screen");
    const key = makeItem("key", "screen", 100, 100, 40, 40, "keyboard");
    makeItem("closer", "screen", 100, 150, 40, 40, "keyboard");
    makeItem("submit", "screen", 100, 400);
    makeItem("recent", "screen", 0, 100);
    nav.register({ id: "key", el: key, screen: "screen", group: "keyboard",
      neighbors: { down: "submit", left: "recent", right: null } });
    nav.focus("key");
    expect(nav.move("down")).toBe(true);
    expect(nav.current()).toBe("submit");
    nav.focus("key");
    expect(nav.move("left")).toBe(true);
    expect(nav.current()).toBe("recent");
    nav.focus("key");
    expect(nav.move("right")).toBe(false);
    nav.setDisabled("submit", true);
    expect(nav.move("down")).toBe(false);
    expect(nav.current()).toBe("key");
  });

  it("skips disabled and disconnected items", () => {
    nav.scopeScreen("screen");
    makeItem("a", "screen", 0, 0);
    const b = makeItem("b", "screen", 200, 0);
    makeItem("c", "screen", 400, 0);
    b.remove(); // disconnected
    nav.setDisabled("c", true);
    nav.focus("a", { pushHistory: false });
    expect(nav.move("right")).toBe(false);
  });

  it("pushes history on moves and pops it for Back", () => {
    nav.scopeScreen("screen");
    makeItem("a", "screen", 0, 0);
    makeItem("b", "screen", 200, 0);
    nav.focus("a", { pushHistory: false });
    nav.move("right");
    expect(nav.history()).toEqual(["a"]);
    expect(nav.popHistory()).toBe("a");
    expect(nav.popHistory()).toBeNull();
  });

  it("favors same-group members on lateral moves", () => {
    nav.scopeScreen("screen");
    // Row 1 (group r1): a -> b. Row 2 (group r2) offset below.
    makeItem("a", "screen", 0, 0, 100, 40, "r1");
    makeItem("b", "screen", 200, 0, 100, 40, "r1");
    makeItem("c", "screen", 220, 60, 100, 40, "r2");
    nav.focus("a", { pushHistory: false });
    nav.move("right");
    expect(nav.current()).toBe("b");
  });

  it("focuses first candidate when nothing is focused", () => {
    nav.scopeScreen("screen");
    makeItem("a", "screen", 0, 0);
    makeItem("b", "screen", 200, 0);
    expect(nav.move("down")).toBe(true);
    expect(nav.current()).toBe("a");
  });
});
