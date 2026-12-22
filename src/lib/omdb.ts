import type { Title, TitleDetails, TitleType, SearchResultPage, OmdbResponseError } from "./models";

/**
 * OMDb data service.
 *
 * Requests go directly to https://www.omdbapi.com with the API key. The key is
 * injected at build time from VITE_OMDB_API_KEY. Anyone can extract a key
 * shipped in a web bundle or a .vpkg — see README for the
 * honest trade-offs and the recommended production approach (a small backend
 * proxy).
 *
 * The browser hits OMDb directly; CORS is verified to be permitted by OMDb
 * (it responds with Access-Control-Allow-Origin: *), so no dev proxy is needed
 * and the production Vega WebView uses the identical code path.
 */

const API_BASE = "https://www.omdbapi.com/";

export const OMDB_API_KEY = ((import.meta.env.VITE_OMDB_API_KEY as string | undefined) ?? "").trim();

/**
 * Optional backend proxy (see server/omdb-proxy). When set, requests go to
 * the proxy URL WITHOUT the API key — the key lives only on the server.
 */
export const OMDB_PROXY_URL = ((import.meta.env.VITE_OMDB_PROXY_URL as string | undefined) ?? "").trim();

export type ApiMode = "proxy" | "direct" | "none";

export function apiMode(): ApiMode {
  if (OMDB_PROXY_URL) return "proxy";
  if (OMDB_API_KEY) return "direct";
  return "none";
}

export function hasApiKey(): boolean {
  return apiMode() !== "none";
}

function makeError(kind: OmdbResponseError["kind"], message: string, status?: number): OmdbResponseError {
  const err = new Error(message) as OmdbResponseError;
  err.kind = kind;
  err.status = status;
  return err;
}

// ---------------------------------------------------------------- normalization

function na(value: string | undefined): string | null {
  if (!value) return null;
  const v = value.trim();
  if (!v || v.toUpperCase() === "N/A") return null;
  return v;
}

function naList(value: string | undefined, separator: string): string[] {
  const v = na(value);
  if (!v) return [];
  return v
    .split(separator)
    .map((s) => s.trim())
    .filter(Boolean);
}

function titleType(raw: string | undefined): TitleType {
  return raw === "series" ? "series" : "movie";
}

function posterOrFallback(poster: string | undefined): string | null {
  const p = na(poster);
  if (!p || !/^https:\/\//i.test(p)) return null;
  return p;
}

// ------------------------------------------------------------- response parsing

interface OmdbSearchItem {
  imdbID?: string;
  Title?: string;
  Year?: string;
  Type?: string;
  Poster?: string;
}

interface OmdbDetailItem extends OmdbSearchItem {
  Rated?: string;
  Runtime?: string;
  Genre?: string;
  Director?: string;
  Writer?: string;
  Actors?: string;
  Plot?: string;
  Language?: string;
  Country?: string;
  Awards?: string;
  imdbRating?: string;
  totalSeasons?: string;
  Response?: string;
  Error?: string;
}

function itemToTitle(item: OmdbSearchItem, idPrefix: string): Title {
  const year = na(item.Year);
  return {
    id: `${idPrefix}${item.imdbID ?? Math.random().toString(36).slice(2)}`,
    imdbId: na(item.imdbID),
    title: na(item.Title) ?? "Untitled",
    year,
    type: titleType(item.Type),
    posterUrl: posterOrFallback(item.Poster),
    rating: null,
    runtime: null,
    genres: [],
    plot: null,
    director: null,
    cast: [],
  };
}

function detailToTitle(item: OmdbDetailItem, idPrefix: string): TitleDetails {
  const base = itemToTitle(item, idPrefix);
  return {
    ...base,
    rating: na(item.imdbRating),
    runtime: na(item.Runtime),
    genres: naList(item.Genre, ","),
    plot: na(item.Plot),
    director: na(item.Director),
    cast: naList(item.Actors, ","),
    rated: na(item.Rated),
    country: na(item.Country),
    language: na(item.Language),
    awards: na(item.Awards),
    seasons: na(item.totalSeasons),
    totalSeasons: (() => {
      const ts = na(item.totalSeasons);
      if (!ts) return null;
      const n = Number.parseInt(ts, 10);
      return Number.isFinite(n) ? n : null;
    })(),
  };
}

function assertOk(response: Response): void {
  if (!response.ok) {
    throw makeError("network", `OMDb request failed with HTTP ${response.status}`, response.status);
  }
}

async function parseJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw makeError("parse", "OMDb returned a response that is not valid JSON");
  }
}

interface OmdbEnvelope {
  Response?: string;
  Error?: string;
}

function assertOmdbOk(payload: unknown): void {
  if (payload && typeof payload === "object") {
    const env = payload as OmdbEnvelope;
    if (env.Response === "False") {
      throw makeError("api", env.Error || "OMDb returned an error");
    }
  }
}

function buildUrl(params: Record<string, string>): string {
  const useProxy = !!OMDB_PROXY_URL;
  const url = new URL(useProxy ? OMDB_PROXY_URL : API_BASE);
  for (const [key, value] of Object.entries(params)) {
    if (useProxy && key === "apikey") continue;
    url.searchParams.set(key, value);
  }
  return url.toString();
}

// Session caches: details are immutable enough, searches live briefly.
const detailsCache = new Map<string, TitleDetails>();
const searchCache = new Map<string, { expires: number; page: SearchResultPage }>();
const SEARCH_CACHE_MS = 2 * 60 * 1000;

/** Test-only: clear in-memory response caches. */
export function __clearOmdbCachesForTests(): void {
  detailsCache.clear();
  searchCache.clear();
  seasonCache.clear();
}

async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw makeError("network", err instanceof Error ? err.message : "Network request failed");
  }
  assertOk(response);
  return parseJson(response);
}

// ------------------------------------------------------------------ public API

export interface SearchFilters {
  /** OMDb `type` filter. */
  type?: "movie" | "series";
  /** OMDb `y` release-year filter. */
  year?: string;
}

export async function searchTitles(
  query: string,
  page: number,
  signal?: AbortSignal,
  filters: SearchFilters = {}
): Promise<SearchResultPage> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { titles: [], page: 0, totalResults: 0, hasMore: false };
  }
  const year = filters.year?.trim() ?? "";
  const cacheKey = `${trimmed.toLowerCase()}|${page}|${filters.type ?? ""}|${year}`;
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.page;

  const params: Record<string, string> = { apikey: OMDB_API_KEY, s: trimmed, page: String(page) };
  if (filters.type) params.type = filters.type;
  if (year) params.y = year;
  const url = buildUrl(params);
  const payload = await fetchJson(url, signal);
  assertOmdbOk(payload);
  if (!payload || typeof payload !== "object" || !Array.isArray((payload as { Search?: unknown }).Search)) {
    throw makeError("parse", "OMDb search response has no Search array");
  }
  const data = payload as { Search: OmdbSearchItem[]; totalResults?: string };
  const total = Number.parseInt(na(data.totalResults) ?? "0", 10);
  const titles = data.Search.filter((item) => !!na(item.imdbID)).map((item) => itemToTitle(item, "omdb:"));
  const perPage = titles.length || 10;
  const result: SearchResultPage = {
    titles,
    page,
    totalResults: total,
    hasMore: page * perPage < total,
  };
  searchCache.set(cacheKey, { expires: Date.now() + SEARCH_CACHE_MS, page: result });
  return result;
}

export async function getTitleDetails(imdbId: string, signal?: AbortSignal): Promise<TitleDetails> {
  const cached = detailsCache.get(imdbId);
  if (cached) return cached;
  const url = buildUrl({ apikey: OMDB_API_KEY, i: imdbId, plot: "full" });
  const payload = await fetchJson(url, signal);
  assertOmdbOk(payload);
  if (!payload || typeof payload !== "object" || !na((payload as OmdbDetailItem).imdbID)) {
    throw makeError("parse", "OMDb details response has no imdbID");
  }
  const details = detailToTitle(payload as OmdbDetailItem, "omdb:");
  detailsCache.set(imdbId, details);
  return details;
}

// ------------------------------------------------------------ seasons (TV)

export interface EpisodeInfo {
  /** Episode number within the season (1-based, from OMDb Episode field). */
  episode: number;
  /** Episode title; null when OMDb omits it (UI falls back to "Episode N"). */
  title: string | null;
  imdbId: string | null;
}

interface OmdbEpisodeItem {
  Title?: string;
  Episode?: string;
  imdbID?: string;
  imdbRating?: string;
  Response?: string;
  Error?: string;
}

/** In-memory cache: "tt…#sN" → episode list. Season lists are stable. */
const seasonCache = new Map<string, EpisodeInfo[]>();

/**
 * Fetch the episode list for one season via OMDb's season endpoint
 * (i=ID&Season=N). Results are cached in memory for the session. Throws
 * OmdbResponseError on network/api/parse failure. A season OMDb knows
 * nothing about resolves to an empty list (not an error).
 */
export async function getSeasonEpisodes(imdbId: string, season: number, signal?: AbortSignal): Promise<EpisodeInfo[]> {
  const cacheKey = `${imdbId}#s${season}`;
  const cached = seasonCache.get(cacheKey);
  if (cached) return cached;

  const url = buildUrl({ apikey: OMDB_API_KEY, i: imdbId, Season: String(season) });
  const payload = await fetchJson(url, signal);
  // OMDb returns Response:"False"/"Series or season not found" for unknown
  // seasons — treat as empty, not an error.
  if (payload && typeof payload === "object") {
    const env = payload as OmdbEpisodeItem;
    if (env.Response === "False") {
      seasonCache.set(cacheKey, []);
      return [];
    }
  }
  if (!payload || typeof payload !== "object" || !Array.isArray((payload as { Episodes?: unknown }).Episodes)) {
    throw makeError("parse", "OMDb season response has no Episodes array");
  }
  const data = payload as { Episodes: OmdbEpisodeItem[] };
  const episodes: EpisodeInfo[] = data.Episodes.map((e) => ({
    episode: Number.parseInt(na(e.Episode) ?? "0", 10),
    title: na(e.Title),
    imdbId: na(e.imdbID),
  })).filter((e) => e.episode > 0);
  seasonCache.set(cacheKey, episodes);
  return episodes;
}
