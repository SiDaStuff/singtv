import { useEffect, useState } from "react";
import { TitleCard } from "./TitleCard";
import { hasApiKey, getTitleDetails } from "../lib/omdb";
import { hasTmdbKey, tmdbPopularMovies, tmdbPopularTv, tmdbTrending } from "../lib/tmdb";
import type { Title } from "../lib/models";

interface Row {
  id: string;
  heading: string;
  titles: Title[];
}

// Curated fallback when no TMDB key is configured (OMDb-only builds).
const FEATURED_MOVIES = ["tt0111161", "tt0068646", "tt0468569", "tt1375666", "tt0133093", "tt0816692"];
const FEATURED_SERIES = ["tt0903747", "tt0944947", "tt0108778", "tt0386676", "tt0141842", "tt4574334"];

async function featuredRow(
  id: string,
  heading: string,
  ids: string[],
  signal: AbortSignal
): Promise<Row | null> {
  const results = await Promise.allSettled(ids.map((imdbId) => getTitleDetails(imdbId, signal)));
  const titles = results
    .filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof getTitleDetails>>> => r.status === "fulfilled")
    .map((r) => r.value);
  return titles.length > 0 ? { id, heading, titles } : null;
}

/**
 * Home discovery rows. With a TMDB key: Trending / Popular Movies / Popular
 * Series. Otherwise (OMDb-only builds): Featured Movies / Featured Series from
 * a small curated IMDb list. Renders nothing when no data source is configured.
 */
export function DiscoveryRows({
  active,
  onSelectTitle,
}: {
  active: boolean;
  onSelectTitle: (title: Title) => void;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function load(): Promise<Row[]> {
      if (hasTmdbKey()) {
        const [trending, movies, tv] = await Promise.allSettled([
          tmdbTrending(controller.signal),
          tmdbPopularMovies(controller.signal),
          tmdbPopularTv(controller.signal),
        ]);
        const out: Row[] = [];
        if (trending.status === "fulfilled" && trending.value.length > 0) {
          out.push({ id: "trending", heading: "Trending Now", titles: trending.value.slice(0, 12) });
        }
        if (movies.status === "fulfilled" && movies.value.length > 0) {
          out.push({ id: "movies", heading: "Popular Movies", titles: movies.value.slice(0, 12) });
        }
        if (tv.status === "fulfilled" && tv.value.length > 0) {
          out.push({ id: "tv", heading: "Popular Series", titles: tv.value.slice(0, 12) });
        }
        return out;
      }
      if (!hasApiKey()) return [];
      const [movies, tv] = await Promise.all([
        featuredRow("movies", "Featured Movies", FEATURED_MOVIES, controller.signal),
        featuredRow("tv", "Featured Series", FEATURED_SERIES, controller.signal),
      ]);
      return [movies, tv].filter((r): r is Row => r !== null);
    }

    load()
      .then((out) => {
        if (!cancelled) {
          setRows(out);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) setLoaded(true);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  // Keep the component mounted (Home is kept alive); only show when Home is
  // the visible screen and there is something to display.
  if (!hasApiKey() || !active || rows.length === 0) {
    if (active && !loaded && hasApiKey()) {
      return (
        <div className="discovery-loading" role="status" aria-live="polite">
          <span className="muted">Loading discovery…</span>
        </div>
      );
    }
    return null;
  }

  return (
    <div className="discovery-rows">
      {rows.map((row) => (
        <section className="row-section" key={row.id} aria-label={row.heading}>
          <div className="row-header">
            <h2 className="title-md">{row.heading}</h2>
          </div>
          <div className="row-scroller">
            {row.titles.map((title) => (
              <TitleCard
                key={`${row.id}-${title.id}`}
                title={title}
                focusId={`disc-${row.id}-${title.id}`}
                screen="home"
                group={`disc-${row.id}`}
                onSelect={onSelectTitle}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
