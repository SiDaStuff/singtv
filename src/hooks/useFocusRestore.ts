import { useEffect } from "react";
import { nav } from "../lib/spatialNav";

/**
 * Restores focus (and, via browser scroll anchoring of the focused element,
 * approximate scroll position) when a screen mounts. Call once per screen
 * with a preferred default focus id for the first visit.
 */
export function useFocusRestore(screen: string, defaultFocusId: string | null): void {
  useEffect(() => {
    nav.scopeScreen(screen);
    const current = nav.current();
    const el = nav.currentElement();
    if (!current || !el || !el.isConnected) {
      if (defaultFocusId) {
        nav.focus(defaultFocusId, { pushHistory: false });
      }
    } else {
      // Re-focus the previous element to restore scroll position.
      nav.focus(current, { pushHistory: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);
}
