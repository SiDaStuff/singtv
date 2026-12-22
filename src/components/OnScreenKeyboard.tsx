import { FocusButton } from "./FocusButton";

export interface OnScreenKeyboardProps {
  value: string;
  onChange: (next: string) => void;
  onSubmit: () => void;
  disabled?: boolean;
}

// Six columns keep the keyboard in a compact side panel on a TV.
export const KEYBOARD_KEYS = [..."abcdefghijklmnopqrstuvwxyz1234567890"];

export function OnScreenKeyboard({ value, onChange, onSubmit, disabled }: OnScreenKeyboardProps) {
  return (
    <div className="kb" role="group" aria-label="On-screen keyboard">
      <div className="kb-letters">
        {KEYBOARD_KEYS.map((key) => (
          <FocusButton key={key} focusId={`kb-${key}`} screen="search" group="keyboard"
            className="kb-key" onClick={() => onChange(value + key)} disabled={disabled}
            ariaLabel={`Key ${key.toUpperCase()}`}>
            {key.toUpperCase()}
          </FocusButton>
        ))}
      </div>
      <div className="kb-edit-row">
        <FocusButton focusId="kb-space" screen="search" group="keyboard" className="kb-key kb-action"
          onClick={() => onChange(value + " ")} disabled={disabled} ariaLabel="Space">Space</FocusButton>
        <FocusButton focusId="kb-backspace" screen="search" group="keyboard" className="kb-key kb-action"
          onClick={() => onChange(value.slice(0, -1))} disabled={disabled} ariaLabel="Delete last character">Delete</FocusButton>
        <FocusButton focusId="kb-clear" screen="search" group="keyboard" className="kb-key kb-action"
          onClick={() => onChange("")} disabled={disabled} ariaLabel="Clear search text">Clear</FocusButton>
      </div>
      <FocusButton focusId="search-submit" screen="search" className="btn btn-primary kb-submit"
        onClick={() => onSubmit()} disabled={disabled || !value.trim()} ariaLabel="Search">Search</FocusButton>
    </div>
  );
}
