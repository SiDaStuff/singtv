/**
 * Playback / accessibility preferences (persisted in localStorage).
 */
export interface Prefs {
  /** Auto-play the next episode when the current one ends (series). */
  autoplayNext: boolean;
  /** Subtitle language code; "" = off/default. */
  subtitle: string;
  /** Disable scale/motion animations where supported. */
  reduceMotion: boolean;
}

const KEY = "singtv:prefs";

export const DEFAULT_PREFS: Prefs = {
  autoplayNext: true,
  subtitle: "",
  reduceMotion: false,
};

/** Subtitle languages offered in Settings (label + keepfast `sub` code). */
export const SUBTITLE_LANGUAGES: Array<{ label: string; code: string }> = [
  { label: "Off", code: "" },
  { label: "English", code: "en" },
  { label: "Spanish", code: "es" },
  { label: "French", code: "fr" },
  { label: "German", code: "de" },
  { label: "Portuguese", code: "pt" },
];

let current: Prefs | null = null;

function read(): Prefs | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      autoplayNext: parsed.autoplayNext !== false,
      subtitle: typeof parsed.subtitle === "string" ? parsed.subtitle : "",
      reduceMotion: parsed.reduceMotion === true,
    };
  } catch {
    return null;
  }
}

export function loadPrefs(): Prefs {
  if (!current) current = read() ?? { ...DEFAULT_PREFS };
  applyReduceMotion(current.reduceMotion);
  return { ...current };
}

/** Synchronous snapshot for components/effects (loads once if needed). */
export function getPrefs(): Prefs {
  return current ? { ...current } : loadPrefs();
}

export function savePrefs(patch: Partial<Prefs>): Prefs {
  const next: Prefs = { ...getPrefs(), ...patch };
  current = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* best-effort */
  }
  applyReduceMotion(next.reduceMotion);
  return { ...next };
}

function applyReduceMotion(on: boolean): void {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("reduce-motion", on);
}

/** Test-only: reset the in-memory snapshot. */
export function __resetPrefsForTests(): void {
  current = null;
}
