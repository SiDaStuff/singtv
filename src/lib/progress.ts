/**
 * Continue-watching persistence.
 *
 * Two trackers feed one store:
 * 1. MEDIA_DATA snapshots from the active provider.
 * 2. Our own fallback records written from PLAYER_EVENT timeupdate/ended,
 *    keyed by the id we embedded — so progress works for imdb-embeds too.
 *
 * localStorage key: 'progress'. Pure functions are exported for tests;
 * storage access is guarded (private mode / cleared storage must not crash).
 */

const STORAGE_KEY = "progress";

export interface ProgressRecord {
  /** Our stable item id (e.g. "omdb:tt0133093"). */
  id: string;
  /** "movie" | "series" */
  type: "movie" | "series";
  title: string;
  /** Seconds watched. */
  watched: number;
  /** Duration in seconds, when known. */
  duration: number | null;
  /** Epoch ms. */
  last_updated: number;
  /** Episode identity for series, when known. */
  season?: number;
  episode?: number;
  /** Artwork / metadata for the Continue Watching card + direct resume. */
  posterUrl?: string | null;
  year?: string | null;
  tmdbId?: number | null;
  /** True once the item reached its end (hidden from Continue Watching). */
  completed?: boolean;
}

function safeParse(json: string | null): unknown {
  if (!json) return null;
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function loadProgress(): ProgressRecord[] {
  if (typeof localStorage === "undefined") return [];
  const parsed = safeParse(localStorage.getItem(STORAGE_KEY));
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (r): r is ProgressRecord =>
      !!r && typeof r === "object" && typeof (r as ProgressRecord).id === "string"
  );
}

function saveProgress(records: ProgressRecord[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // storage full/blocked: progress is best-effort
  }
}

/** Upsert one record (by id), most recently updated last. */
export function upsertProgress(record: ProgressRecord): void {
  const all = loadProgress().filter((r) => r.id !== record.id);
  all.push(record);
  saveProgress(all.slice(-50));
}

export function getProgress(id: string): ProgressRecord | undefined {
  return loadProgress().find((r) => r.id === id);
}

/**
 * Latest progress record for a title, including per-episode series records
 * (ids like "{itemId}:s1e3"). Returns undefined for completed-only history.
 */
export function getTitleProgress(itemId: string): ProgressRecord | undefined {
  return loadProgress()
    .filter((r) => (r.id === itemId || r.id.startsWith(`${itemId}:s`)) && !r.completed)
    .sort((a, b) => b.last_updated - a.last_updated)[0];
}

/** Remove a single record (e.g. "Remove from Continue Watching"). */
export function removeProgress(id: string): void {
  saveProgress(loadProgress().filter((r) => r.id !== id));
}

/** Remove every progress record (Settings → Clear Continue Watching). */
export function clearProgress(): void {
  saveProgress([]);
}

/** Records worth showing in a Continue Watching row (partially watched). */
export function continueWatching(): ProgressRecord[] {
  return loadProgress()
    .filter(
      (r) =>
        !r.completed &&
        r.watched > 30 &&
        (r.duration == null || r.watched < r.duration * 0.97)
    )
    .sort((a, b) => b.last_updated - a.last_updated)
    .slice(0, 10);
}

/** The newest watched episode represents a series in title-level history. */
function titleId(id: string): string {
  return id.replace(/:s\d+e\d+$/, "");
}

/** Watch history includes finished titles, with one entry per movie/show. */
export function recentlyWatched(): ProgressRecord[] {
  const seen = new Set<string>();
  return loadProgress()
    .filter((record) => typeof record.title === "string" && Number.isFinite(record.watched) && record.watched > 0)
    .sort((a, b) => b.last_updated - a.last_updated)
    .filter((record) => {
      const id = titleId(record.id);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .slice(0, 12);
}

/** Removing a show from history also removes its older episode records. */
export function removeWatchedTitle(id: string): void {
  const target = titleId(id);
  saveProgress(loadProgress().filter((record) => titleId(record.id) !== target));
}

/** "S2E4" badge from a record, when it carries episode identity. */
export function episodeBadge(record: ProgressRecord): string | null {
  if (record.season != null && record.episode != null) {
    return `S${record.season}E${record.episode}`;
  }
  return null;
}

/** Short human label for a Continue Watching card ("42 min left", "18 min in"). */
export function formatProgressLabel(record: ProgressRecord): string {
  const m = Math.floor(record.watched / 60);
  if (record.duration != null && record.duration > record.watched) {
    const left = Math.max(1, Math.round((record.duration - record.watched) / 60));
    return `${left} min left`;
  }
  return `${m} min in`;
}

/**
 * Progress storage key: item id, plus per-episode keying for series so
 * S1E1 and S1E2 keep separate positions. Format: "{itemId}:s{n}e{n}".
 */
export function progressKey(itemId: string, season?: number, episode?: number): string {
  if (season != null && episode != null) {
    return `${itemId}:s${season}e${episode}`;
  }
  return itemId;
}

/**
 * Continue-watching label for a record. Series show "Show · S1E3 — 20 min
 * left"; movies just "20 min left"/"18 min in".
 */
export function continueLabel(record: ProgressRecord): string {
  const time = formatProgressLabel(record);
  if (record.type === "series" && record.season != null && record.episode != null) {
    return `S${record.season}E${record.episode} — ${time}`;
  }
  return time;
}

/**
 * Map an MEDIA_DATA payload (documented 'progress' shape) into our record
 * when it carries a recognizable TMDB/imdb key. Returns null if unusable.
 */
export function fromMediaData(
  data: unknown,
  /** our id for the currently embedded item */
  currentId: string,
  type: "movie" | "series",
  title: string
): ProgressRecord | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const watched = Number(d.progress ?? d.currentTime ?? d.watched);
  const duration = Number(d.duration ?? d.runtime);
  if (!Number.isFinite(watched) || watched <= 0) return null;
  return {
    id: currentId,
    type,
    title,
    watched,
    duration: Number.isFinite(duration) && duration > 0 ? duration : null,
    last_updated: Date.now(),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** VidUp sends the entire library. Only take the active movie or episode. */
export function vidUpProgress(
  data: Record<string, unknown>,
  tmdbId: number,
  kind: "movie" | "tv",
  season?: number,
  episode?: number
): { watched: number; duration: number; updated?: number } | null {
  const entry = data[(kind === "tv" ? "t" : "m") + tmdbId];
  if (!isRecord(entry) || entry.id !== tmdbId || entry.type !== kind) return null;
  let sample = entry;
  if (kind === "tv") {
    if (season == null || episode == null) return null;
    const episodes = entry.show_progress;
    const match = isRecord(episodes) && episodes[`s${season}e${episode}`];
    if (isRecord(match) && match.season === season && match.episode === episode) {
      sample = match;
    } else if (entry.last_season_watched !== season || entry.last_episode_watched !== episode) return null;
  }
  if (!isRecord(sample.progress)) return null;
  const { watched, duration } = sample.progress;
  if (typeof watched !== "number" || !Number.isFinite(watched) || watched < 0 ||
      typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0) return null;
  const updated = typeof sample.last_updated === "number" && Number.isFinite(sample.last_updated) ? sample.last_updated : undefined;
  return { watched, duration, updated };
}

/** Upsert using a metadata-preserving merge (keeps poster/year/tmdbId). */
export function upsertProgressWithMeta(record: ProgressRecord): void {
  const existing = getProgress(record.id);
  upsertProgress({
    ...existing,
    ...record,
    posterUrl: record.posterUrl ?? existing?.posterUrl ?? null,
    year: record.year ?? existing?.year ?? null,
    tmdbId: record.tmdbId ?? existing?.tmdbId ?? null,
  });
}
