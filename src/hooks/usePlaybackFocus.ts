import { useCallback, useEffect } from "react";
import { nav } from "../lib/spatialNav";

/** Keep remote input on app controls even when a nested player takes focus. */
export function usePlaybackFocus(enabled: boolean, screen: string, selector: string, fallback: string) {
  const restoreFocus = useCallback(() => {
    if (!enabled) return;
    nav.scopeScreen(screen);
    const current = nav.currentElement();
    const id = nav.current();
    if (id && current?.isConnected && current.matches(selector) &&
        nav.focus(id, { pushHistory: false })) return;
    nav.focus(fallback, { pushHistory: false });
  }, [enabled, screen, selector, fallback]);

  useEffect(() => {
    if (!enabled) return;
    let blurTimer: number | undefined;
    const checkFocus = () => {
      if (!document.activeElement?.matches(selector)) restoreFocus();
    };
    const onBlur = () => {
      window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(checkFocus, 0);
    };
    restoreFocus();
    document.addEventListener("focusin", checkFocus, true);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", checkFocus);
    window.addEventListener("singtv:fullscreenexit", restoreFocus);
    const timer = window.setInterval(checkFocus, 500);
    return () => {
      window.clearTimeout(blurTimer);
      window.clearInterval(timer);
      document.removeEventListener("focusin", checkFocus, true);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", checkFocus);
      window.removeEventListener("singtv:fullscreenexit", restoreFocus);
    };
  }, [enabled, selector, restoreFocus]);

  return restoreFocus;
}
