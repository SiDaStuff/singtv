import { useEffect } from "react";
import { nav } from "../lib/spatialNav";
import { directionFromKey } from "../lib/geometry";
import { platform } from "../lib/platform";
import { isActivateKey, isBackKey, isTextField } from "../lib/keys";
import * as restartCombo from "./restartCombo";

export type BackHandler = () => boolean | void;
export type SelectHandler = () => boolean | void;

interface UseDpadOptions {
  /** Called when a handled D-pad event should not scroll the page. */
  enabled?: boolean;
  onBack?: BackHandler;
  onSelect?: SelectHandler;
}

/**
 * Global key handling for TV remote simulation.
 *
 * - Arrow keys drive spatial navigation and are always preventDefault-ed so
 *   the page never scrolls underneath the focus engine.
 * - Enter activates the focused element (click).
 * - Escape/Backspace is Back: a screen-level operation handled by onBack.
 * - When an input/textarea is focused (text entry), keys pass through
 *   untouched except Escape, which dismisses the keyboard.
 * - Hidden restart combo: Enter ×3 then Back ×3 (each within 4s windows)
 *   reloads the app — an escape hatch if the UI ever wedges.
 *
 * In the Fire TV Android shell, MainActivity forwards the remote's Back key
 * as a keydown with keyCode 27, so the isBackKey() branch below covers both
 * browser and device.
 */
export function useDpad({ enabled = true, onBack, onSelect }: UseDpadOptions = {}): void {
  useEffect(() => {
    if (!enabled) return;

    function handleKeyDown(event: KeyboardEvent): void {
      // The Android shell dispatches keys on `window`, so fall back to the
      // focused element to detect active text entry (e.g. system keyboard).
      const rawTarget = event.target as Element | null;
      const target = rawTarget && rawTarget.tagName ? rawTarget : document.activeElement;
      const inTextField = isTextField(target);
      const back = isBackKey(event, target);

      // Restart combo tracking runs before anything else so the escape hatch
      // works from any screen, including while a text field has focus.
      if (back) restartCombo.recordBack();
      else if (isActivateKey(event)) restartCombo.recordEnter();
      else if (event.key.startsWith("Arrow")) restartCombo.recordOther();

      if (back) {
        if (inTextField && event.key === "Backspace") return; // let text editing delete
        event.preventDefault();
        if (inTextField) {
          platform.dismissKeyboard();
          (target as HTMLElement).blur();
          return;
        }
        // Back is a screen-level operation: focus-history pops made in-screen
        // moves feel like accidental navigation, and screen transitions
        // already reset the history on the way in. onBack handles the rest.
        onBack?.();
        return;
      }

      if (inTextField) {
        // Down/Up arrows exit the text field into the rest of the page
        // (e.g. from the search input to results or the Back button).
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          platform.dismissKeyboard();
          (target as HTMLElement).blur();
          nav.move(event.key === "ArrowDown" ? "down" : "up");
          return;
        }
        return; // preserve normal text editing
      }

      const direction = directionFromKey(event.key);
      if (direction) {
        event.preventDefault();
        nav.move(direction);
        return;
      }

      if (isActivateKey(event)) {
        event.preventDefault();
        const el = nav.currentElement();
        if (el) {
          if (onSelect) {
            const handled = onSelect();
            if (handled === false) return;
          }
          el.click();
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled, onBack, onSelect]);
}
