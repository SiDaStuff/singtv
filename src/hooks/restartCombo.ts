/**
 * Hidden restart combo: Enter ×3 followed by Back ×3 reloads the app.
 *
 * Pure tracker (unit-testable) plus a `performRestart` side effect.
 * Rules:
 * - Each phase must complete within COMBO_WINDOW_MS of its first press,
 *   otherwise progress resets.
 * - Any D-pad arrow press between phases resets progress (the combo is a
 *   deliberate sequence, not accidental clicking).
 * - The same button repeated past the phase count keeps the phase full.
 *   Moving from Enter-phase to Back-phase starts the Back window fresh.
 */

const COMBO_WINDOW_MS = 4000;
const PRESSES_REQUIRED = 3;

interface ComboState {
  enterCount: number;
  enterWindowStart: number;
  backCount: number;
  backWindowStart: number;
}

let state: ComboState = { enterCount: 0, enterWindowStart: 0, backCount: 0, backWindowStart: 0 };

export function resetCombo(): void {
  state = { enterCount: 0, enterWindowStart: 0, backCount: 0, backWindowStart: 0 };
}

/** Pure transition: returns true when the full combo completes. */
export function comboTransition(
  s: ComboState,
  press: "enter" | "back" | "other",
  now: number
): boolean {
  if (press === "other") {
    return false; // caller resets on arrows via recordOther
  }
  if (press === "enter") {
    // any back progress is voided; restart the enter window if stale
    if (s.backCount > 0) s.backCount = 0;
    if (s.enterCount === 0 || now - s.enterWindowStart > COMBO_WINDOW_MS) {
      s.enterCount = 1;
      s.enterWindowStart = now;
    } else {
      s.enterCount = Math.min(PRESSES_REQUIRED, s.enterCount + 1);
    }
    return false;
  }
  // back press
  if (s.enterCount < PRESSES_REQUIRED) {
    // Enter phase not complete — a back press during it counts toward
    // nothing (and cancels any partial back progress)
    s.backCount = 0;
    return false;
  }
  if (s.backCount === 0 || now - s.backWindowStart > COMBO_WINDOW_MS) {
    s.backCount = 1;
    s.backWindowStart = now;
  } else {
    s.backCount = Math.min(PRESSES_REQUIRED, s.backCount + 1);
  }
  if (s.backCount >= PRESSES_REQUIRED) {
    return true;
  }
  return false;
}

export function recordEnter(): void {
  if (comboTransition(state, "enter", Date.now())) performRestart();
}

export function recordBack(): void {
  if (comboTransition(state, "back", Date.now())) performRestart();
}

/** Arrow/other keys reset combo progress — the combo must be deliberate. */
export function recordOther(): void {
  state = { enterCount: 0, enterWindowStart: 0, backCount: 0, backWindowStart: 0 };
}

function performRestart(): void {
  resetCombo();
  // Full reload re-runs the boot path (splash, config load, focus restore) —
  // the closest thing to an app restart a web view can do.
  window.location.reload();
}

/** Exposed for tests. */
export function _state(): ComboState {
  return { ...state };
}
