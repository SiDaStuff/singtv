/** Domain models shared by browser and Vega WebView builds. */

export type TitleType = "movie" | "series";

/** Display model. Every field is optional/normalized — no raw "N/A" leaks to the UI. */
export interface Title {
  /** Stable navigation/focus id, e.g. "omdb:tt0117731". */
  id: string;
  imdbId: string | null;
  /** TMDB id when known — preferred for keepfast embeds. */
  tmdbId?: number | null;
  title: string;
  year: string | null;
  type: TitleType;
  posterUrl: string | null;
  /** Landscape backdrop when a source provides one; OMDb has no equivalent. */
  backdropUrl?: string | null;
  rating: string | null; // IMDb rating, 0-10
  runtime: string | null;
  genres: string[];
  plot: string | null;
  director: string | null;
  cast: string[];
}

export interface TitleDetails extends Title {
  rated: string | null;
  country: string | null;
  language: string | null;
  awards: string | null;
  seasons: string | null;
  totalSeasons: number | null;
}

export interface SearchResultPage {
  titles: Title[];
  page: number;
  totalResults: number;
  hasMore: boolean;
}

export interface OmdbResponseError extends Error {
  kind: "network" | "api" | "parse" | "empty";
  status?: number;
}
