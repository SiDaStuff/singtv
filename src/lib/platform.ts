/**
 * Platform adapter: the only place that knows about the host shell.
 *
 * - Browser: keyboard events drive everything; nothing native to consult.
 * - Vega OS: the React Native shell renders a WebView with
 *   allowSystemKeyEvents, so the remote's Back key arrives here as a
 *   `keydown` with keyCode 27 (Escape-like) — handled by useDpad. D-pad
 *   arrows (37-40) and Enter (13) are delivered to web content by default
 *   on Vega, so no extra wiring is needed.
 *
 * The adapter stays tiny on purpose: both hosts speak plain DOM key events.
 */

export interface PlatformAdapter {
  /** true when running inside the Vega WebView shell. */
  isNative: boolean;
  /** Dismiss the soft keyboard if visible. */
  dismissKeyboard(): void;
}

function detectVega(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as Record<string, unknown>;
  // The Vega RN shell injects the RN webview postMessage channel.
  return !!w.ReactNativeWebView;
}

export function getPlatform(): PlatformAdapter {
  return {
    isNative: detectVega(),
    dismissKeyboard() {
      if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    },
  };
}

export const platform = getPlatform();
