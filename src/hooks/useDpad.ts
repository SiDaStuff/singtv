import { useEffect } from "react";
import { nav } from "../lib/spatialNav";
import { directionFromKey } from "../lib/geometry";
import { platform } from "../lib/platform";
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
 * On Vega, the remote's Back key is delivered to web content as a keydown
 * with keyCode 27 (requires allowSystemKeyEvents on the shell's WebView), so
 * the Escape branch below covers both browser and device.
 */
export function useDpad({ enabled = true, onBack, onSelect }: UseDpadOptions = {}): void {
  useEffect(() => {
    if (!enabled) return;

    function isTextField(el: Element | null): boolean {
      if (!el) return false;
      const tag = el.tagName.toLowerCase();
      return tag === "input" || tag === "textarea" || (el as HTMLElement).isContentEditable;
    }

    function handleKeyDown(event: KeyboardEvent): void {
      const target = event.target as Element | null;
      const inTextField = isTextField(target);

      // Restart combo tracking runs before anything else so the escape hatch
      // works from any screen, including while a text field has focus.
      const isBackKey = event.key === "Escape" || (event.key === "Backspace" && !inTextField) || event.keyCode === 27;
      if (isBackKey) restartCombo.recordBack();
      else if (event.key === "Enter" || event.key === " ") restartCombo.recordEnter();
      else if (event.key.startsWith("Arrow")) restartCombo.recordOther();

      // Escape always means "dismiss keyboard first, then back".
      // keyCode 27 is the hardware Back key on Vega; some device keymaps
      // deliver it with a non-standard event.key, so normalize.
      const isBack = event.key === "Escape" || (event.key === "Backspace" && !inTextField) || event.keyCode === 27;
      if (isBack) {
        if (event.key === "Backspace" && inTextField) return; // let text editing delete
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

      if (event.key === "Enter" || event.key === " ") {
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
