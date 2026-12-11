/**
 * Deterministic spatial navigation for a TV D-pad.
 *
 * Every focusable element is registered with a stable string id and a DOM
 * anchor element. Arrow keys move focus by geometric distance (with
 * alignment bonus), Enter activates, Escape is Back. The browser's native
 * focus ring is suppressed — we render our own — but real focus is kept on
 * the element so screen readers and Fire TV's system UI behave normally.
 *
 * Focus history powers Back-navigation: Escape pops the stack before falling
 * back to screen-level back behavior.
 */

import type { Direction } from "./geometry";

export interface FocusableRegistration {
  id: string;
  el: HTMLElement;
  /** Screen/group the item belongs to, used to scope searches. */
  screen: string;
  /** Row-major hint: items in the same row share this key for straight-line movement. */
  group?: string;
  disabled?: boolean;
}

export type FocusListener = (id: string | null, el: HTMLElement | null) => void;

interface NavEngine {
  register(item: FocusableRegistration): void;
  unregister(id: string): void;
  setDisabled(id: string, disabled: boolean): void;
  focus(id: string, opts?: { pushHistory?: boolean }): boolean;
  move(direction: Direction): boolean;
  current(): string | null;
  currentElement(): HTMLElement | null;
  history(): string[];
  popHistory(): string | null;
  resetHistory(): void;
  scopeScreen(screen: string): void;
  activeScreen(): string | null;
  setListener(fn: FocusListener): void;
}

const ALIGNMENT_BONUS = 0.85; // prefer items whose centers line up
const SAME_GROUP_BONUS = 120; // prefer staying within a row/column

function createNavEngine(): NavEngine {
  const items = new Map<string, FocusableRegistration>();
  let focusedId: string | null = null;
  let history: string[] = [];
  let screenScope: string | null = null;
  let listener: FocusListener | null = null;

  function notify(): void {
    if (!listener) return;
    const el = focusedId ? (items.get(focusedId)?.el ?? null) : null;
    listener(focusedId, el);
  }

  function candidates(): FocusableRegistration[] {
    const out: FocusableRegistration[] = [];
    for (const item of items.values()) {
      if (item.disabled) continue;
      if (screenScope && item.screen !== screenScope) continue;
      if (!item.el.isConnected) continue;
      // skip elements that are effectively invisible
      const style = window.getComputedStyle(item.el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      out.push(item);
    }
    return out;
  }

  function rectOf(el: HTMLElement): DOMRect {
    return el.getBoundingClientRect();
  }

  function focus(item: FocusableRegistration, pushHistory: boolean): boolean {
    const prev = focusedId;
    focusedId = item.id;
    if (pushHistory && prev && prev !== item.id) {
      history.push(prev);
      if (history.length > 64) history.shift();
    }
    item.el.focus({ preventScroll: true });
    notify();
    return true;
  }

  function focusById(id: string, opts?: { pushHistory?: boolean }): boolean {
    const item = items.get(id);
    if (!item || item.disabled || !item.el.isConnected) return false;
    return focus(item, opts?.pushHistory ?? true);
  }

  function move(direction: Direction): boolean {
    const current = focusedId ? items.get(focusedId) : undefined;
    const pool = candidates();
    if (pool.length === 0) return false;
    if (!current || !current.el.isConnected) {
      // Nothing focused (or focus lost) — focus the first item in reading order.
      const first = pool[0]!;
      return focus(first, false);
    }

    const from = rectOf(current.el);
    const fromCx = from.left + from.width / 2;
    const fromCy = from.top + from.height / 2;

    let best: FocusableRegistration | null = null;
    let bestScore = Infinity;

    for (const candidate of pool) {
      if (candidate.id === current.id) continue;
      const to = rectOf(candidate.el);
      const toCx = to.left + to.width / 2;
      const toCy = to.top + to.height / 2;

      const dx = toCx - fromCx;
      const dy = toCy - fromCy;

      // Must be in the requested direction with a small tolerance.
      const tolerance = 1;
      if (direction === "left" && dx >= -tolerance) continue;
      if (direction === "right" && dx <= tolerance) continue;
      if (direction === "up" && dy >= -tolerance) continue;
      if (direction === "down" && dy <= tolerance) continue;

      const primary = direction === "left" || direction === "right" ? Math.abs(dx) : Math.abs(dy);
      const secondary = direction === "left" || direction === "right" ? Math.abs(dy) : Math.abs(dx);

      let score = primary + secondary * (direction === "left" || direction === "right" ? 1 : 1);
      // Alignment bonus: reward centers lining up perpendicular to the move.
      const perp = direction === "left" || direction === "right" ? dy : dx;
      if (Math.abs(perp) < 8) score *= ALIGNMENT_BONUS;
      // Same-row/column grouping keeps horizontal moves inside a row.
      if (current.group && candidate.group === current.group) score -= SAME_GROUP_BONUS;

      // Contained groups (e.g. the on-screen keyboard): when the focused
      // element belongs to one, moves never escape it — an edge key stays
      // put instead of flying to an unrelated control.
      if (current.group === "keyboard" && candidate.group !== "keyboard") continue;

      if (score < bestScore) {
        bestScore = score;
        best = candidate;
      }
    }

    if (best) return focus(best, true);
    return false;
  }

  return {
    register(item) {
      items.set(item.id, item);
    },
    unregister(id) {
      items.delete(id);
    },
    setDisabled(id, disabled) {
      const item = items.get(id);
      if (item) item.disabled = disabled;
    },
    focus: focusById,
    move,
    current: () => focusedId,
    currentElement: () => (focusedId ? (items.get(focusedId)?.el ?? null) : null),
    history: () => [...history],
    popHistory: () => history.pop() ?? null,
    resetHistory: () => {
      history = [];
    },
    scopeScreen(screen) {
      screenScope = screen;
      // Drop focus if it's not in the new scope.
      if (focusedId) {
        const item = items.get(focusedId);
        if (!item || item.screen !== screen) {
          focusedId = null;
          notify();
        }
      }
    },
    activeScreen: () => screenScope,
    setListener(fn) {
      listener = fn;
    },
  };
}

export const nav = createNavEngine();
