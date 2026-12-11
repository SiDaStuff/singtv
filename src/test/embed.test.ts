import { describe, it, expect } from "vitest";
import {
  buildEmbedUrl,
  hasPlayableId,
  applyPlayerEvent,
  parsePlayerMessage,
  clampSeek,
  formatTime,
  kfCommand,
  SEEK_STEP_SECONDS,
  advanceSeekStreak,
  SEEK_STREAK_RESET,
  type SeekStreak,
  seekStepForStreak,
} from "../lib/embed";

describe("embed URL builder", () => {
  it("builds a movie embed from TMDB id", () => {
    expect(buildEmbedUrl({ kind: "movie", tmdbId: 603 })).toBe("https://keepfast.st/embed/movie/603");
  });

  it("builds a movie embed from imdb fallback", () => {
    expect(buildEmbedUrl({ kind: "movie", imdbId: "tt0133093" })).toBe(
      "https://keepfast.st/embed/movie?imdb=tt0133093"
    );
  });

  it("prefers tmdb over imdb", () => {
    const url = buildEmbedUrl({ kind: "movie", tmdbId: 603, imdbId: "tt0133093" });
    expect(url).toBe("https://keepfast.st/embed/movie/603");
  });

  it("builds an episode embed from tmdb + season + episode", () => {
    expect(buildEmbedUrl({ kind: "series", tmdbId: 1396, season: 1, episode: 3 })).toBe(
      "https://keepfast.st/embed/tv/1396/1/3"
    );
  });

  it("builds an episode embed from imdb + season + episode", () => {
    const url = buildEmbedUrl({ kind: "series", imdbId: "tt0903747", season: 2, episode: 5 });
    expect(url).toBe("https://keepfast.st/embed/tv?imdb=tt0903747&season=2&episode=5");
  });

  it("builds a whole-show embed from tmdb only", () => {
    expect(buildEmbedUrl({ kind: "series", tmdbId: 1396 })).toBe("https://keepfast.st/embed/tv/1396");
  });

  it("whole-show imdb without season omits episode params", () => {
    const url = buildEmbedUrl({ kind: "series", imdbId: "tt0903747" });
    expect(url).toBe("https://keepfast.st/embed/tv?imdb=tt0903747");
  });

  it("appends query options", () => {
    const url = buildEmbedUrl(
      { kind: "movie", tmdbId: 603 },
      { t: 90, autoplay: true, color: "#83dfca", title: false, poster: false, autonext: true, nextbutton: true }
    );
    const u = new URL(url);
    expect(u.searchParams.get("t")).toBe("90");
    expect(u.searchParams.get("autoplay")).toBe("1");
    expect(u.searchParams.get("color")).toBe("83dfca"); // '#' stripped
    expect(u.searchParams.get("title")).toBe("false");
    expect(u.searchParams.get("poster")).toBe("false");
    expect(u.searchParams.has("autonext")).toBe(true);
    expect(u.searchParams.has("nextbutton")).toBe(true);
  });

  it("ignores non-positive start time", () => {
    const url = new URL(buildEmbedUrl({ kind: "movie", tmdbId: 603 }, { t: 0 }));
    expect(url.searchParams.has("t")).toBe(false);
  });

  it("throws when no id is available", () => {
    expect(() => buildEmbedUrl({ kind: "movie" })).toThrow();
    expect(() => buildEmbedUrl({ kind: "series" })).toThrow();
  });

  it("hasPlayableId reflects id presence", () => {
    expect(hasPlayableId("tt1", null)).toBe(true);
    expect(hasPlayableId(null, 603)).toBe(true);
    expect(hasPlayableId(null, null)).toBe(false);
    expect(hasPlayableId("")).toBe(false);
  });
});

describe("player messages", () => {
  it("parses PLAYER_EVENT and MEDIA_DATA, rejects others", () => {
    expect(parsePlayerMessage({ type: "PLAYER_EVENT", data: {} })).toEqual({ type: "PLAYER_EVENT", data: {} });
    expect(parsePlayerMessage({ type: "MEDIA_DATA", data: { progress: 5 } })).toEqual({
      type: "MEDIA_DATA",
      data: { progress: 5 },
    });
    expect(parsePlayerMessage({ type: "OTHER" })).toBeNull();
    expect(parsePlayerMessage("noise")).toBeNull();
    expect(parsePlayerMessage(null)).toBeNull();
    expect(parsePlayerMessage(42)).toBeNull();
  });

  it("applyPlayerEvent tracks play/pause/ended and time", () => {
    const s0 = { playing: false, currentTime: 0, duration: 0 };
    const s1 = applyPlayerEvent(s0, { event: "play", currentTime: 1, duration: 600 });
    expect(s1.playing).toBe(true);
    const s2 = applyPlayerEvent(s1, { event: "timeupdate", currentTime: 31, duration: 600 });
    expect(s2.currentTime).toBe(31);
    const s3 = applyPlayerEvent(s2, { event: "seeked", currentTime: 200, duration: 600 });
    expect(s3.currentTime).toBe(200);
    expect(s3.playing).toBe(true); // seek does not change playing
    const s4 = applyPlayerEvent(s3, { event: "pause", currentTime: 200, duration: 600 });
    expect(s4.playing).toBe(false);
    const s5 = applyPlayerEvent(s4, { event: "ended", currentTime: 600, duration: 600 });
    expect(s5.playing).toBe(false);
    expect(s5.currentTime).toBe(600);
  });

  it("applyPlayerEvent ignores invalid numbers", () => {
    const s = applyPlayerEvent({ playing: true, currentTime: 10, duration: 100 }, {
      event: "timeupdate",
      currentTime: NaN,
      duration: -5,
    });
    expect(s.currentTime).toBe(10);
    expect(s.duration).toBe(100);
  });

  it("applyPlayerEvent applies the vidfast playerstatus snapshot", () => {
    const s0 = { playing: false, currentTime: 0, duration: 0 };
    const s1 = applyPlayerEvent(s0, {
      event: "playerstatus",
      currentTime: 90,
      duration: 1200,
      playing: true,
      muted: false,
      volume: 0.5,
    });
    expect(s1.playing).toBe(true);
    expect(s1.currentTime).toBe(90);
    expect(s1.duration).toBe(1200);
    const s2 = applyPlayerEvent(s1, { event: "playerstatus", currentTime: 95, duration: 1200, playing: false });
    expect(s2.playing).toBe(false);
    // without a playing flag, playing state is preserved
    const s3 = applyPlayerEvent(s2, { event: "playerstatus", currentTime: 100, duration: 1200 });
    expect(s3.playing).toBe(false);
  });

  it("kfCommand shapes messages", () => {
    expect(kfCommand("play")).toEqual({ type: "KF_CMD", cmd: "play" });
    expect(kfCommand("seek", 42)).toEqual({ type: "KF_CMD", cmd: "seek", value: 42 });
  });
});

describe("scrubber math", () => {
  it("steps by 10s", () => {
    expect(SEEK_STEP_SECONDS).toBe(10);
    expect(clampSeek(100, 10, 600)).toBe(110);
    expect(clampSeek(100, -10, 600)).toBe(90);
  });

  it("clamps to [0, duration]", () => {
    expect(clampSeek(5, -10, 600)).toBe(0);
    expect(clampSeek(595, 10, 600)).toBe(600);
    expect(clampSeek(0, -30, 600)).toBe(0);
  });

  it("handles unknown duration (no clamp forward)", () => {
    expect(clampSeek(100, 10, 0)).toBe(110);
  });

  it("accelerates the step while the seek streak grows", () => {
    expect(seekStepForStreak(1)).toBe(10);
    expect(seekStepForStreak(2)).toBe(10);
    expect(seekStepForStreak(3)).toBe(30);
    expect(seekStepForStreak(5)).toBe(30);
    expect(seekStepForStreak(6)).toBe(60);
    expect(seekStepForStreak(9)).toBe(60);
    expect(seekStepForStreak(10)).toBe(300);
    expect(seekStepForStreak(25)).toBe(300);
  });

  it("advances the streak for consecutive same-direction presses", () => {
    let s: SeekStreak = { ...SEEK_STREAK_RESET };
    s = advanceSeekStreak(s, 1, 1000);
    s = advanceSeekStreak(s, 1, 1100);
    s = advanceSeekStreak(s, 1, 1200);
    expect(s).toEqual({ count: 3, direction: 1, lastAt: 1200 });
  });

  it("resets the streak on direction change or timeout", () => {
    let s = advanceSeekStreak({ count: 0, direction: 0, lastAt: 0 }, -1, 1000);
    s = advanceSeekStreak(s, -1, 1100);
    expect(s.count).toBe(2);
    // direction flips
    s = advanceSeekStreak(s, 1, 1200);
    expect(s.count).toBe(1);
    // gap larger than the reset window
    s = advanceSeekStreak(s, 1, 1200 + 1201);
    expect(s.count).toBe(1);
  });

  it("formats times", () => {
    expect(formatTime(0)).toBe("0:00");
    expect(formatTime(65)).toBe("1:05");
    expect(formatTime(3600 + 60 * 2 + 9)).toBe("1:02:09");
    expect(formatTime(NaN)).toBe("0:00");
  });
});
