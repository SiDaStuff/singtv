import { FocusButton } from "./FocusButton";

export interface OnScreenKeyboardProps {
  value: string;
  onChange: (next: string) => void;
  onSubmit: () => void;
  disabled?: boolean;
  leftTarget?: string | null;
  rightTarget?: string | null;
}

// Six columns keep the keyboard in a compact side panel on a TV.
export const KEYBOARD_KEYS = [..."abcdefghijklmnopqrstuvwxyz1234567890"];

const EDIT_KEYS = ["kb-space", "kb-backspace", "kb-clear"];

export function OnScreenKeyboard({ value, onChange, onSubmit, disabled, leftTarget = null, rightTarget = null }: OnScreenKeyboardProps) {
  return (
    <div className="kb" role="group" aria-label="On-screen keyboard">
      <div className="kb-letters">
        {KEYBOARD_KEYS.map((key, index) => (
          <FocusButton key={key} focusId={`kb-${key}`} screen="search" group="keyboard"
            className="kb-key" onClick={() => onChange(value + key)} disabled={disabled}
            neighbors={{
              left: index % 6 === 0 ? leftTarget : `kb-${KEYBOARD_KEYS[index - 1]}`,
              right: index % 6 === 5 ? rightTarget : `kb-${KEYBOARD_KEYS[index + 1]}`,
              up: index < 6 ? "search-back" : `kb-${KEYBOARD_KEYS[index - 6]}`,
              down: index < 30 ? `kb-${KEYBOARD_KEYS[index + 6]}` : EDIT_KEYS[Math.floor((index % 6) / 2)],
            }}
            ariaLabel={`Key ${key.toUpperCase()}`}>
            {key.toUpperCase()}
          </FocusButton>
        ))}
      </div>
      <div className="kb-edit-row">
        <FocusButton focusId="kb-space" screen="search" group="keyboard" className="kb-key kb-action"
          neighbors={{ up: "kb-5", down: "search-submit", left: leftTarget, right: "kb-backspace" }}
          onClick={() => onChange(value + " ")} disabled={disabled} ariaLabel="Space">Space</FocusButton>
        <FocusButton focusId="kb-backspace" screen="search" group="keyboard" className="kb-key kb-action"
          neighbors={{ up: "kb-7", down: "search-submit", left: "kb-space", right: "kb-clear" }}
          onClick={() => onChange(value.slice(0, -1))} disabled={disabled} ariaLabel="Delete last character">Delete</FocusButton>
        <FocusButton focusId="kb-clear" screen="search" group="keyboard" className="kb-key kb-action"
          neighbors={{ up: "kb-9", down: "search-submit", left: "kb-backspace", right: rightTarget }}
          onClick={() => onChange("")} disabled={disabled} ariaLabel="Clear search text">Clear</FocusButton>
      </div>
      <FocusButton focusId="search-submit" screen="search" className="btn btn-primary kb-submit"
        neighbors={{ up: "kb-backspace", down: null, left: leftTarget, right: rightTarget }}
        onClick={() => onSubmit()} disabled={disabled || value.trim().length < 2} ariaLabel="Search">Search</FocusButton>
    </div>
  );
}
