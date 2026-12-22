/**
 * Optional TMDB integration: discovery rows (trending/popular) and details.
 * Used when VITE_TMDB_API_KEY is configured; otherwise the app falls back to
 * OMDb-curated discovery and OMDb details.
 */
import type { Title, TitleDetails, TitleType } from "./models";

const BASE = "https://api.themoviedb.org/3";
const IMG = "https://image.tmdb.org/t/p/";

export const TMDB_API_KEY = ((import.meta.env.VITE_TMDB_API_KEY as string | undefined) ?? "").trim();

export function hasTmdbKey(): boolean {
  return TMDB_API_KEY.length > 0;
}

interface TmdbListItem {
  id: number;
  media_type?: string;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_average?: number;
  overview?: string;
}

function listItemToTitle(item: TmdbListItem, fallbackType?: "movie" | "tv"): Title {
  const isTv = (item.media_type ?? fallbackType) === "tv";
  const date = item.release_date ?? item.first_air_date ?? "";
  return {
    id: `tmdb:${isTv ? "tv" : "movie"}:${item.id}`,
    imdbId: null,
    tmdbId: item.id,
    title: item.title ?? item.name ?? "Untitled",
    year: date ? date.slice(0, 4) : null,
    type: isTv ? "series" : "movie",
    posterUrl: item.poster_path ? `${IMG}w342${item.poster_path}` : null,
    backdropUrl: item.backdrop_path ? `${IMG}w780${item.backdrop_path}` : null,
    rating: typeof item.vote_average === "number" && item.vote_average > 0 ? item.vote_average.toFixed(1) : null,
    runtime: null,
    genres: [],
    plot: item.overview || null,
    director: null,
    cast: [],
  };
}

const listCache = new Map<string, { expires: number; titles: Title[] }>();
const LIST_TTL_MS = 10 * 60 * 1000;

async function getList(path: string, fallbackType?: "movie" | "tv", signal?: AbortSignal): Promise<Title[]> {
  if (!TMDB_API_KEY) return [];
  const cached = listCache.get(path);
  if (cached && cached.expires > Date.now()) return cached.titles;
  const url = new URL(`${BASE}${path}`);
  url.searchParams.set("api_key", TMDB_API_KEY);
  url.searchParams.set("language", "en-US");
  url.searchParams.set("page", "1");
  const res = await fetch(url.toString(), { signal, headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`TMDB request failed (${res.status})`);
  const data = (await res.json()) as { results?: TmdbListItem[] };
  const titles = (data.results ?? [])
    .filter((r) => r && (r.media_type ?? fallbackType) !== "person")
    .map((r) => listItemToTitle(r, fallbackType));
  listCache.set(path, { expires: Date.now() + LIST_TTL_MS, titles });
  return titles;
}

export const tmdbTrending = (signal?: AbortSignal) => getList("/trending/all/week", undefined, signal);
export const tmdbPopularMovies = (signal?: AbortSignal) => getList("/movie/popular", "movie", signal);
export const tmdbPopularTv = (signal?: AbortSignal) => getList("/tv/popular", "tv", signal);

function formatRuntime(minutes: number | undefined | null): string | null {
  if (!minutes || minutes <= 0) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

interface TmdbDetail {
  id: number;
  title?: string;
  name?: string;
  overview?: string | null;
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_average?: number;
  release_date?: string;
  first_air_date?: string;
  runtime?: number;
  episode_run_time?: number[];
  genres?: Array<{ name: string }>;
  number_of_seasons?: number;
  original_language?: string;
  production_countries?: Array<{ name: string }>;
  external_ids?: { imdb_id?: string | null };
  credits?: { cast?: Array<{ name: string }>; crew?: Array<{ name: string; job?: string }> };
  created_by?: Array<{ name: string }>;
  seasons?: Array<{ season_number: number }>;
}

/** Fetch TMDB details for a title discovered via TMDB (no IMDb id yet). */
export async function getTmdbDetails(
  tmdbId: number,
  type: TitleType,
  signal?: AbortSignal
): Promise<TitleDetails> {
  const kind = type === "series" ? "tv" : "movie";
  const url = new URL(`${BASE}/${kind}/${tmdbId}`);
  url.searchParams.set("api_key", TMDB_API_KEY);
  url.searchParams.set("language", "en-US");
  url.searchParams.set("append_to_response", "external_ids,credits");
  const res = await fetch(url.toString(), { signal, headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`TMDB request failed (${res.status})`);
  const d = (await res.json()) as TmdbDetail;
  const date = d.release_date ?? d.first_air_date ?? "";
  const director =
    type === "series"
      ? (d.created_by ?? []).map((c) => c.name).join(", ") || null
      : d.credits?.crew?.find((c) => c.job === "Director")?.name ?? null;
  return {
    id: `tmdb:${kind}:${tmdbId}`,
    imdbId: d.external_ids?.imdb_id ?? null,
    tmdbId,
    title: d.title ?? d.name ?? "Untitled",
    year: date ? date.slice(0, 4) : null,
    type,
    posterUrl: d.poster_path ? `${IMG}w342${d.poster_path}` : null,
    backdropUrl: d.backdrop_path ? `${IMG}w780${d.backdrop_path}` : null,
    rating: typeof d.vote_average === "number" && d.vote_average > 0 ? d.vote_average.toFixed(1) : null,
    runtime: formatRuntime(d.runtime ?? d.episode_run_time?.[0]),
    genres: (d.genres ?? []).map((g) => g.name),
    plot: d.overview || null,
    director,
    cast: (d.credits?.cast ?? []).slice(0, 8).map((c) => c.name),
    rated: null,
    country: (d.production_countries ?? []).map((c) => c.name).join(", ") || null,
    language: d.original_language ? d.original_language.toUpperCase() : null,
    awards: null,
    seasons: d.number_of_seasons ? String(d.number_of_seasons) : null,
    totalSeasons: d.number_of_seasons ?? null,
  };
}
