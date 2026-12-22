import { useEffect, useRef, useCallback, useSyncExternalStore } from "react";
import { nav, type FocusNeighbors } from "../lib/spatialNav";

export interface UseFocusableOptions {
  id: string;
  screen: string;
  group?: string;
  disabled?: boolean;
  onFocus?: () => void;
  neighbors?: FocusNeighbors;
}

/**
 * Registers an element with the spatial-navigation engine and keeps it
 * scrolled into view when focused. Returns the props to spread onto the
 * focusable element and whether it is currently focused (for the outline).
 */
export function useFocusable({ id, screen, group, disabled, onFocus, neighbors }: UseFocusableOptions) {
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    nav.register({ id, el, screen, group, disabled, neighbors });
    return () => nav.unregister(id);
  }, [id, screen, group, disabled, neighbors]);

  // Track focus changes to render the outline and scroll into view.
  const [focused] = useFocusedId(id);
  useEffect(() => {
    if (focused && ref.current) {
      onFocus?.();
      ref.current.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "auto" });
    }
  }, [focused, onFocus]);

  const setRef = useCallback((el: HTMLElement | null) => {
    ref.current = el;
  }, []);

  return { ref: setRef, focused, tabIndex: -1 };
}

let currentFocusedId: string | null = null;
const listeners = new Set<() => void>();
nav.setListener((id) => {
  currentFocusedId = id;
  for (const fn of listeners) fn();
});

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function useFocusedId(expect: string): [boolean] {
  const focused = useSyncExternalStore(
    subscribe,
    () => currentFocusedId === expect,
    () => false
  );
  return [focused];
}

export function useFocusedIdGlobal(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => currentFocusedId,
    () => null
  );
}
