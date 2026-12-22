import { describe, it, expect, beforeEach } from "vitest";
import {
  __resetPrefsForTests,
  DEFAULT_PREFS,
  getPrefs,
  loadPrefs,
  savePrefs,
  SUBTITLE_LANGUAGES,
} from "../lib/prefs";

beforeEach(() => {
  localStorage.clear();
  __resetPrefsForTests();
  document.documentElement.classList.remove("reduce-motion");
});

describe("prefs", () => {
  it("returns defaults when nothing is stored", () => {
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
  });

  it("persists changes and reloads them", () => {
    const saved = savePrefs({ autoplayNext: false, subtitle: "es", reduceMotion: true });
    expect(saved).toEqual({ autoplayNext: false, subtitle: "es", reduceMotion: true });
    __resetPrefsForTests();
    expect(loadPrefs()).toEqual({ autoplayNext: false, subtitle: "es", reduceMotion: true });
  });

  it("merges partial patches and keeps prior values", () => {
    savePrefs({ subtitle: "fr" });
    expect(getPrefs().subtitle).toBe("fr");
    savePrefs({ autoplayNext: false });
    expect(getPrefs()).toMatchObject({ subtitle: "fr", autoplayNext: false });
  });

  it("toggles the reduce-motion class on the document element", () => {
    savePrefs({ reduceMotion: true });
    expect(document.documentElement.classList.contains("reduce-motion")).toBe(true);
    savePrefs({ reduceMotion: false });
    expect(document.documentElement.classList.contains("reduce-motion")).toBe(false);
  });

  it("falls back to defaults on corrupt storage", () => {
    localStorage.setItem("singtv:prefs", "{bad json");
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
    localStorage.setItem("singtv:prefs", JSON.stringify({ autoplayNext: "yes", subtitle: 7 }));
    __resetPrefsForTests();
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
  });

  it("offers an off option first in subtitle languages", () => {
    expect(SUBTITLE_LANGUAGES[0]).toEqual({ label: "Off", code: "" });
    expect(new Set(SUBTITLE_LANGUAGES.map((l) => l.code)).size).toBe(SUBTITLE_LANGUAGES.length);
  });
});
