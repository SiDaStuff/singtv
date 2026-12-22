import { useFocusable } from "../hooks/useFocusable";
import type { ReactNode } from "react";
import type { FocusNeighbors } from "../lib/spatialNav";

interface FocusButtonProps {
  focusId: string;
  screen: string;
  group?: string;
  onClick: () => void;
  className?: string;
  disabled?: boolean;
  children: ReactNode;
  ariaLabel?: string;
  neighbors?: FocusNeighbors;
}

/** A remote-focusable button registered with the spatial navigation engine. */
export function FocusButton({
  focusId,
  screen,
  group,
  onClick,
  className = "btn",
  disabled,
  children,
  ariaLabel,
  neighbors,
}: FocusButtonProps) {
  const { ref, focused } = useFocusable({ id: focusId, screen, group, disabled, neighbors });

  return (
    <button
      ref={ref as React.RefCallback<HTMLButtonElement>}
      className={`${className} focusable${focused ? " is-focused" : ""}`}
      disabled={disabled}
      onClick={onClick}
      aria-label={ariaLabel}
    >
      {children}
    </button>
  );
}
