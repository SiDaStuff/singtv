/**
 * keepfast.st embed URL builder and player message handling.
 *
 * Backend facts (provider docs):
 * - Movie:   https://keepfast.st/embed/movie/{tmdbId}  OR /embed/movie?imdb=tt…
 * - Episode: https://keepfast.st/embed/tv/{tmdbId}/{s}/{e}  OR /embed/tv?imdb=tt…&season=..&episode=..
 * - Show:    https://keepfast.st/embed/tv/{tmdbId}
 * - Events:  window messages {type:'PLAYER_EVENT', data:{event,currentTime,duration}}
 *            and {type:'MEDIA_DATA', data:...} (progress).
 * - Commands: frame.contentWindow.postMessage({type:'KF_CMD', cmd, value}, '*')
 */

import type { TitleType } from "./models";

export const EMBED_BASE = "https://keepfast.st/embed/";

export interface EmbedQueryOptions {
  /** start time in seconds */
  t?: number;
  sub?: string;
  autoplay?: boolean;
  /** accent color, hex without '#' */
  color?: string;
  title?: boolean;
  poster?: boolean;
  autonext?: boolean;
  nextbutton?: boolean;
}

export interface EmbedSource {
  kind: TitleType;
  /** TMDB id when known (preferred). */
  tmdbId?: number;
  /** OMDb IMDb id, e.g. "tt0133093" (fallback). */
  imdbId?: string | null;
  /** Season/episode for tv kind (1-based). */
  season?: number;
  episode?: number;
}

function appendQuery(url: URL, opts: EmbedQueryOptions): void {
  if (opts.t != null && Number.isFinite(opts.t) && opts.t > 0) {
    url.searchParams.set("t", String(Math.floor(opts.t)));
  }
  if (opts.sub) url.searchParams.set("sub", opts.sub);
  if (opts.autoplay != null) url.searchParams.set("autoplay", opts.autoplay ? "1" : "0");
  if (opts.color) url.searchParams.set("color", opts.color.replace(/^#/, ""));
  if (opts.title != null) url.searchParams.set("title", opts.title ? "true" : "false");
  if (opts.poster != null) url.searchParams.set("poster", opts.poster ? "true" : "false");
  if (opts.autonext) url.searchParams.set("autonext", "");
  if (opts.nextbutton) url.searchParams.set("nextbutton", "");
}

/**
 * Builds the embed URL. Prefers TMDB id; falls back to the ?imdb= form.
 * For tv, both season and episode must be present (episode embed);
 * otherwise the whole-show embed is produced.
 */
export function buildEmbedUrl(source: EmbedSource, opts: EmbedQueryOptions = {}): string {
  const url = new URL(EMBED_BASE);
  if (source.kind === "movie") {
    if (source.tmdbId != null) {
      url.pathname += `movie/${source.tmdbId}`;
    } else if (source.imdbId) {
      url.pathname += "movie";
      url.searchParams.set("imdb", source.imdbId);
    } else {
      throw new Error("Cannot build movie embed: no tmdbId or imdbId");
    }
  } else {
    if (source.tmdbId != null && source.season != null && source.episode != null) {
      url.pathname += `tv/${source.tmdbId}/${source.season}/${source.episode}`;
    } else if (source.tmdbId != null) {
      url.pathname += `tv/${source.tmdbId}`;
    } else if (source.imdbId) {
      url.pathname += "tv";
      url.searchParams.set("imdb", source.imdbId);
      if (source.season != null) url.searchParams.set("season", String(source.season));
      if (source.episode != null) url.searchParams.set("episode", String(source.episode));
    } else {
      throw new Error("Cannot build tv embed: no tmdbId or imdbId");
    }
  }
  appendQuery(url, opts);
  return url.toString();
}

/** True when the item carries an id keepfast can embed. */
export function hasPlayableId(imdbId?: string | null, tmdbId?: number | null): boolean {
  return tmdbId != null || !!imdbId;
}

// ------------------------------------------------------------------ messages

export type PlayerEventName =
  | "play"
  | "pause"
  | "seeked"
  | "ended"
  | "timeupdate"
  | "episodechange"
  | "playerstatus";

export interface PlayerEventData {
  event: PlayerEventName;
  currentTime: number;
  duration: number;
  /** vidfast playerstatus payload: playback + audio state snapshot. */
  playing?: boolean;
  muted?: boolean;
  volume?: number;
}

export interface PlayerState {
  playing: boolean;
  currentTime: number;
  duration: number;
}

/** Apply one PLAYER_EVENT payload to player state (pure; tested). */
export function applyPlayerEvent(state: PlayerState, data: PlayerEventData): PlayerState {
  const next: PlayerState = {
    playing: state.playing,
    currentTime: Number.isFinite(data.currentTime) ? data.currentTime : state.currentTime,
    duration: Number.isFinite(data.duration) && data.duration > 0 ? data.duration : state.duration,
  };
  switch (data.event) {
    case "play":
      next.playing = true;
      break;
    case "pause":
      next.playing = false;
      break;
    case "ended":
      next.playing = false;
      next.currentTime = next.duration || state.currentTime;
      break;
    case "playerstatus":
      // vidfast's getStatus response: full snapshot {currentTime, duration,
      // playing, muted, volume}. The playing flag arrives in the payload
      // itself, not as a separate event.
      if (typeof data.playing === "boolean") next.playing = data.playing;
      break;
    case "seeked":
    case "timeupdate":
    case "episodechange":
      break;
  }
  return next;
}

/** Parse a raw window message; returns null for anything not ours. */
export function parsePlayerMessage(raw: unknown): { type: string; data: unknown } | null {
  if (!raw || typeof raw !== "object") return null;
  const msg = raw as { type?: unknown; data?: unknown };
  if (typeof msg.type !== "string") return null;
  if (msg.type !== "PLAYER_EVENT" && msg.type !== "MEDIA_DATA") return null;
  return { type: msg.type, data: msg.data };
}

// ------------------------------------------------------------------ scrubber

export const SEEK_STEP_SECONDS = 10;

/** Compute the seek target for a -/+ step, clamped to [0, duration]. */
export function clampSeek(current: number, delta: number, duration: number): number {
  const max = Number.isFinite(duration) && duration > 0 ? duration : Infinity;
  const target = current + delta;
  if (target < 0) return 0;
  if (target > max) return max === Infinity ? Math.max(target, 0) : max;
  return target;
}

/**
 * Hold-to-accelerate scrubbing: the more consecutive same-direction seek
 * presses in a row (key-repeat while holding counts), the bigger each step.
 * 1-2 presses: 10s · 3-5: 30s · 6-9: 60s · 10+: 5 min.
 * Any pause (>1200ms between presses), direction change, or non-seek key
 * resets the streak.
 */
export const SEEK_STREAK_RESET_MS = 1200;

export type SeekStreak = { count: number; direction: -1 | 0 | 1; lastAt: number };

export const SEEK_STREAK_RESET: SeekStreak = { count: 0, direction: 0, lastAt: 0 };

const SEEK_STREAK_TIERS: Array<{ min: number; step: number }> = [
  { min: 10, step: 300 },
  { min: 6, step: 60 },
  { min: 3, step: 30 },
  { min: 1, step: SEEK_STEP_SECONDS },
];

export function seekStepForStreak(streak: number): number {
  for (const tier of SEEK_STREAK_TIERS) {
    if (streak >= tier.min) return tier.step;
  }
  return SEEK_STEP_SECONDS;
}

/** Advance the streak state for a seek press; returns the new state. */
export function advanceSeekStreak(state: SeekStreak, direction: -1 | 1, now: number): SeekStreak {
  const timedOut = now - state.lastAt > SEEK_STREAK_RESET_MS;
  const continuing = direction === state.direction && !timedOut;
  return {
    count: continuing ? state.count + 1 : 1,
    direction,
    lastAt: now,
  };
}

/** Format seconds as m:ss or h:mm:ss for the overlay. */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

/** KF_CMD command message builder. */
export function kfCommand(cmd: "play" | "pause" | "seek" | "volume" | "mute", value?: number | boolean | string): {
  type: "KF_CMD";
  cmd: typeof cmd;
  value?: number | boolean | string;
} {
  return { type: "KF_CMD", cmd, value };
}
