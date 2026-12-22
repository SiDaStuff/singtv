import { useCallback, useState } from "react";
import { useFocusable } from "../hooks/useFocusable";

export interface OnScreenKeyboardProps {
  /** Current input value; keys append/backspace. */
  value: string;
  onChange: (next: string) => void;
  /** Submit the current query. */
  onSubmit: () => void;
  /** Leave the keyboard / search field (Esc-equivalent). */
  onExit: () => void;
  /** Disables keys while a search is in flight. */
  disabled?: boolean;
}

/** QWERTY layout, 10 keys per row for uniform D-pad geometry. */
const ROWS: string[][] = [
  [..."1234567890"],
  [..."qwertyuiop"],
  [..."asdfghjkl"],
  [..."zxcvbnm"],
  ["Space", "Search"],
];

const KEY_LABELS: Record<string, string> = {
  Space: "␣ Space",
  Search: "⏎ Search",
};

const ALL_KEYS = ROWS.flat();

function Key({
  label,
  keyboardKey,
  onActivate,
  disabled,
}: {
  label: string;
  keyboardKey: string;
  onActivate: (key: string) => void;
  disabled?: boolean;
}) {
  const { ref, focused } = useFocusable({
    id: `kb-${keyboardKey}`,
    screen: "search",
    group: "keyboard",
    disabled,
  });
  return (
    <button
      ref={ref as React.RefCallback<HTMLButtonElement>}
      className={`kb-key glass focusable focus-scale${focused ? " is-focused" : ""}`}
      onClick={() => onActivate(keyboardKey)}
      aria-label={`Key ${label}`}
      disabled={disabled}
    >
      {label}
    </button>
  );
}

/**
 * D-pad friendly on-screen keyboard for the search field. Keys are spatially
 * navigable (geometric engine); Enter on a key activates it.
 */
export function OnScreenKeyboard({ value, onChange, onSubmit, onExit, disabled }: OnScreenKeyboardProps) {
  const [shift, setShift] = useState(false);
  const activate = useCallback(
    (key: string): void => {
      if (disabled) return;
      if (key === "Space") {
        onChange(value + " ");
      } else if (key === "Search") {
        onSubmit();
      } else if (key === "Shift") {
        setShift((s) => !s);
      } else if (key.length === 1) {
        const isLetter = /[a-z]/.test(key);
        onChange(value + (shift && isLetter ? key.toUpperCase() : key));
        if (shift && isLetter) setShift(false); // one-shot shift like a TV keyboard
      }
    },
    [value, onChange, onSubmit, disabled, shift]
  );

  const labelFor = (k: string): string => {
    if (KEY_LABELS[k]) return KEY_LABELS[k]!;
    if (shift && /^[a-z]$/.test(k)) return k.toUpperCase();
    return k;
  };

  return (
    <div className="kb" role="group" aria-label="On-screen keyboard">
      <div className="kb-rows">
        {ROWS.map((row) => (
          <div className="kb-row" key={row[0]}>
            {row.map((k) => (
              <Key
                key={k}
                label={labelFor(k)}
                keyboardKey={k}
                onActivate={activate}
                disabled={disabled}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="kb-edit-row">
        <ShiftKey active={shift} onToggle={() => activate("Shift")} disabled={disabled} />
        <BkspKey onBackspace={() => onChange(value.slice(0, -1))} disabled={disabled} />
        <ClearKey onClear={() => onChange("")} disabled={disabled} />
        <ExitKey onExit={onExit} />
      </div>
    </div>
  );
}

function ShiftKey({ active, onToggle, disabled }: { active: boolean; onToggle: () => void; disabled?: boolean }) {
  const { ref, focused } = useFocusable({ id: "kb-shift", screen: "search", group: "keyboard", disabled });
  return (
    <button
      ref={ref as React.RefCallback<HTMLButtonElement>}
      className={`kb-key kb-wide glass focusable focus-scale${active ? " is-active" : ""}${focused ? " is-focused" : ""}`}
      onClick={onToggle}
      aria-label={active ? "Shift on" : "Shift off"}
      aria-pressed={active}
      disabled={disabled}
    >
      ⇧ Shift
    </button>
  );
}

function BkspKey({ onBackspace, disabled }: { onBackspace: () => void; disabled?: boolean }) {
  const { ref, focused } = useFocusable({ id: "kb-backspace", screen: "search", group: "keyboard", disabled });
  return (
    <button
      ref={ref as React.RefCallback<HTMLButtonElement>}
      className={`kb-key kb-wide glass focusable focus-scale${focused ? " is-focused" : ""}`}
      onClick={onBackspace}
      aria-label="Backspace"
      disabled={disabled}
    >
      ⌫ Delete
    </button>
  );
}

function ClearKey({ onClear, disabled }: { onClear: () => void; disabled?: boolean }) {
  const { ref, focused } = useFocusable({ id: "kb-clear", screen: "search", group: "keyboard", disabled });
  return (
    <button
      ref={ref as React.RefCallback<HTMLButtonElement>}
      className={`kb-key kb-wide glass focusable focus-scale${focused ? " is-focused" : ""}`}
      onClick={onClear}
      aria-label="Clear search text"
      disabled={disabled}
    >
      ✕ Clear
    </button>
  );
}

function ExitKey({ onExit }: { onExit: () => void }) {
  const { ref, focused } = useFocusable({ id: "kb-exit", screen: "search", group: "keyboard" });
  return (
    <button
      ref={ref as React.RefCallback<HTMLButtonElement>}
      className={`kb-key kb-wide glass focusable focus-scale${focused ? " is-focused" : ""}`}
      onClick={onExit}
      aria-label="Close keyboard"
    >
      ↓ Hide keyboard
    </button>
  );
}

export const KEYBOARD_KEYS = ALL_KEYS;
