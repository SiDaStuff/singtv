import { describe, it, expect } from "vitest";
import {
  applyPlayerEvent,
  isPlayerEventName,
  nextEpisode,
  type PlayerState,
} from "../lib/embed";

describe("nextEpisode", () => {
  it("advances within the season when the season end is unknown", () => {
    expect(nextEpisode(2, 5)).toEqual({ season: 2, episode: 6 });
  });

  it("stays in the same season before the last episode", () => {
    expect(nextEpisode(1, 3, 10)).toEqual({ season: 1, episode: 4 });
  });

  it("rolls over to the next season after the last episode", () => {
    expect(nextEpisode(1, 10, 10)).toEqual({ season: 2, episode: 1 });
  });
});

describe("isPlayerEventName", () => {
  it("accepts the documented event set", () => {
    for (const name of [
      "play",
      "pause",
      "seeked",
      "ended",
      "timeupdate",
      "episodechange",
      "playerstatus",
      "ready",
      "controlstatechange",
      "volumechange",
      "buffering",
      "autoplayblocked",
    ]) {
      expect(isPlayerEventName(name)).toBe(true);
    }
  });

  it("rejects unknown and empty names", () => {
    expect(isPlayerEventName("")).toBe(false);
    expect(isPlayerEventName("MEDIA_DATA")).toBe(false);
    expect(isPlayerEventName("PLAYER_EVENT")).toBe(false);
  });
});

describe("applyPlayerEvent", () => {
  const base: PlayerState = { playing: false, currentTime: 10, duration: 100 };

  it("applies play and pause", () => {
    expect(applyPlayerEvent(base, { event: "play", currentTime: 11, duration: 100 })).toMatchObject({
      playing: true,
      currentTime: 11,
      buffering: false,
    });
    expect(
      applyPlayerEvent({ ...base, playing: true }, { event: "pause", currentTime: 12, duration: 100 })
    ).toMatchObject({ playing: false, currentTime: 12 });
  });

  it("syncs muted/volume/buffering from playerstatus snapshots", () => {
    const next = applyPlayerEvent(base, {
      event: "playerstatus",
      currentTime: 42,
      duration: 120,
      playing: true,
      muted: true,
      volume: 0.5,
      buffering: false,
    });
    expect(next).toMatchObject({
      playing: true,
      currentTime: 42,
      duration: 120,
      muted: true,
      volume: 0.5,
      buffering: false,
    });
  });

  it("keeps existing state for absent playerstatus flags", () => {
    const prev: PlayerState = { ...base, muted: true, volume: 0.3, buffering: true };
    const next = applyPlayerEvent(prev, {
      event: "playerstatus",
      currentTime: 10,
      duration: 100,
    });
    expect(next.muted).toBe(true);
    expect(next.volume).toBe(0.3);
    expect(next.buffering).toBe(true);
  });

  it("reads audio and playback snapshots on push events without a status poll", () => {
    expect(applyPlayerEvent(base, { event: "volumechange", currentTime: 12, duration: 100,
      playing: true, muted: true, volume: 0.4 })).toMatchObject({ playing: true, muted: true, volume: 0.4 });
    expect(applyPlayerEvent(base, { event: "timeupdate", currentTime: 15, duration: 100,
      playing: true, muted: false })).toMatchObject({ playing: true, muted: false, currentTime: 15 });
  });

  it("resets timing when the embed advances to the next episode", () => {
    const next = applyPlayerEvent(
      { playing: true, currentTime: 98, duration: 100 },
      { event: "episodechange", currentTime: 98, duration: 100 }
    );
    expect(next.currentTime).toBe(0);
    expect(next.duration).toBe(0);
    expect(next.buffering).toBe(true);
  });

  it("marks ended items complete and clears buffering on seeked/timeupdate", () => {
    expect(applyPlayerEvent(base, { event: "ended", currentTime: 100, duration: 100 })).toMatchObject({
      playing: false,
      currentTime: 100,
    });
    expect(
      applyPlayerEvent({ ...base, buffering: true }, { event: "seeked", currentTime: 50, duration: 100 })
    ).toMatchObject({ buffering: false, currentTime: 50 });
    expect(
      applyPlayerEvent({ ...base, buffering: true }, { event: "timeupdate", currentTime: 15, duration: 100 })
    ).toMatchObject({ buffering: false, currentTime: 15 });
  });

  it("ignores non-finite or non-positive duration updates", () => {
    const next = applyPlayerEvent({ playing: true, currentTime: 20, duration: 100 }, {
      event: "timeupdate",
      currentTime: Number.NaN,
      duration: 0,
    });
    expect(next.currentTime).toBe(20);
    expect(next.duration).toBe(100);
  });
});
