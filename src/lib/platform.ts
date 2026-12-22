/**
 * Platform adapter: the only place that knows about the host shell.
 *
 * - Browser: keyboard events drive everything; nothing native to consult.
 * - Fire TV Android shell (android/): MainActivity forwards the remote's
 *   D-pad/Enter/Back as keydown events (Back => Escape keyCode 27) and exposes
 *   a small `window.AndroidShell` bridge for keyboard/reload control.
 * - Legacy Vega RN shell (if ever embedded): `window.ReactNativeWebView`.
 *
 * DOM key events are the shared contract, so the adapter stays tiny.
 */

export interface AndroidShellBridge {
  dismissKeyboard?: () => void;
  showKeyboard?: () => void;
  reload?: () => void;
}

declare global {
  interface Window {
    AndroidShell?: AndroidShellBridge;
    ReactNativeWebView?: unknown;
  }
}

export interface PlatformAdapter {
  /** true when running inside the Fire TV Android WebView shell. */
  isAndroid: boolean;
  /** true when running inside any native host shell. */
  isNative: boolean;
  /** Dismiss the soft keyboard if visible. */
  dismissKeyboard(): void;
  /** Ask the host to show the system soft keyboard for a focused input. */
  showKeyboard(): void;
  /** Reload the app through the host (falls back to location.reload). */
  reload(): void;
}

function bridge(): AndroidShellBridge | undefined {
  if (typeof window === "undefined") return undefined;
  return window.AndroidShell;
}

export function getPlatform(): PlatformAdapter {
  const shell = bridge();
  const isAndroid = !!shell;
  const isNative = isAndroid || (typeof window !== "undefined" && !!window.ReactNativeWebView);
  return {
    isAndroid,
    isNative,
    dismissKeyboard() {
      if (shell?.dismissKeyboard) {
        shell.dismissKeyboard();
        return;
      }
      if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    },
    showKeyboard() {
      shell?.showKeyboard?.();
    },
    reload() {
      if (shell?.reload) {
        shell.reload();
        return;
      }
      if (typeof window !== "undefined") window.location.reload();
    },
  };
}

export const platform = getPlatform();
