/** Shared keyboard helpers so every screen interprets remote keys the same way. */

export function isTextField(el: EventTarget | null): boolean {
  // Native remote events are dispatched on window, which has no tagName.
  if (!(el instanceof Element)) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea") return true;
  if ((el as HTMLElement).isContentEditable) return true;
  const editable = el.getAttribute("contenteditable");
  return editable === "" || editable === "true";
}

/**
 * Back: Escape, or the hardware Back key (delivered as keyCode 27 by the
 * Fire TV shell). Backspace counts as Back only outside text fields, where it
 * must keep deleting characters.
 */
export function isBackKey(event: KeyboardEvent, target?: Element | null): boolean {
  if (event.key === "Escape" || event.keyCode === 27) return true;
  if (event.key === "Backspace") {
    const el = target ?? (event.target as Element | null);
    return !isTextField(el);
  }
  return false;
}

export function isActivateKey(event: KeyboardEvent): boolean {
  return event.key === "Enter" || event.key === " ";
}
