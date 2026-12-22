import { useEffect } from "react";
import { nav } from "../lib/spatialNav";

/**
 * Restores focus when a screen becomes active: first choice is the last
 * focused element remembered for THIS screen (even if the user visited other
 * screens since), otherwise the provided default. Call once per screen.
 *
 * `active` lets kept-alive screens (hidden via [hidden]) restore when they
 * are shown again without remounting.
 */
export function useFocusRestore(
  screen: string,
  defaultFocusId: string | null,
  active = true
): void {
  useEffect(() => {
    if (!active) return;
    nav.scopeScreen(screen);
    const rememberedId = nav.remembered(screen);
    if (rememberedId && nav.focus(rememberedId, { pushHistory: false })) {
      return;
    }
    if (defaultFocusId) {
      nav.focus(defaultFocusId, { pushHistory: false });
    }
  }, [screen, active, defaultFocusId]);
}
