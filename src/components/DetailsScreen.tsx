import { useEffect, useState } from "react";
import { FocusButton } from "./FocusButton";
import { PosterImage } from "./TitleCard";
import { useFocusRestore } from "../hooks/useFocusRestore";
import { nav } from "../lib/spatialNav";
import { getTitleDetails } from "../lib/omdb";
import { getTmdbDetails, hasTmdbKey } from "../lib/tmdb";
import { hasPlayableId } from "../lib/embed";
import { getTitleProgress, continueLabel } from "../lib/progress";
import type { PlayTarget } from "./PlayerScreen";
import type { Title, TitleDetails, OmdbResponseError } from "../lib/models";

interface DetailsScreenProps {
  /** May carry only search-level fields; full details are fetched by IMDb id. */
  title: Title;
  onBack: () => void;
  onPlay: (target: PlayTarget) => void;
}

type DetailsState =
  | { phase: "loading" }
  | { phase: "ready"; details: TitleDetails }
  | { phase: "error"; message: string };

export function DetailsScreen({ title, onBack, onPlay }: DetailsScreenProps) {
  const [state, setState] = useState<DetailsState>({ phase: "loading" });

  // While loading/error, focus Back WITHOUT remembering it (so the remembered
  // Play/Resume action survives a round-trip to the Player).
  useEffect(() => {
    if (state.phase === "ready") return;
    nav.focus("details-back", { pushHistory: false, remember: false });
  }, [state.phase]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    setState({ phase: "loading" });
    let request: Promise<TitleDetails>;
    if (title.imdbId) {
      request = getTitleDetails(title.imdbId, controller.signal);
    } else if (title.tmdbId != null && hasTmdbKey()) {
      request = getTmdbDetails(title.tmdbId, title.type, controller.signal);
    } else {
      setState({
        phase: "error",
        message: "This title has no identifier that can be used to load details.",
      });
      return () => {
        cancelled = true;
        controller.abort();
      };
    }

    request
      .then((details) => {
        if (!cancelled) setState({ phase: "ready", details });
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        const omdbErr = err as OmdbResponseError;
        const message =
          omdbErr.kind === "network"
            ? "Could not reach the details service. Check the network connection."
            : omdbErr.message || "Details are unavailable right now.";
        if (!cancelled) setState({ phase: "error", message });
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [title.id, title.imdbId, title.tmdbId, title.type]);

  const readyDetails = state.phase === "ready" ? state.details : null;
  const readyTmdbId = readyDetails ? readyDetails.tmdbId ?? null : null;
  const readyPlayable = readyDetails ? hasPlayableId(readyDetails.imdbId, readyTmdbId) : false;
  const readyResume = readyDetails ? getTitleProgress(readyDetails.id) : undefined;
  const readyHasResume = !!(
    readyResume &&
    readyPlayable &&
    readyResume.type === "series" &&
    readyResume.season != null &&
    readyResume.episode != null
  );
  const readyDefaultFocus = readyHasResume ? "details-resume" : readyPlayable ? "details-play" : "details-back";
  useFocusRestore("details", readyDefaultFocus, state.phase === "ready");

  if (state.phase === "loading") {
    return (
      <div className="screen" aria-label="Details">
        <div className="top-bar back-row">
          <FocusButton focusId="details-back" screen="details" onClick={onBack} ariaLabel="Back">
            Back
          </FocusButton>
        </div>
        <div className="status-block" role="status">
          <div className="spinner" aria-hidden />
          <p className="body-lg muted">Loading details…</p>
        </div>
      </div>
    );
  }

  if (state.phase === "error") {
    return (
      <div className="screen" aria-label="Details">
        <div className="top-bar back-row">
          <FocusButton focusId="details-back" screen="details" onClick={onBack} ariaLabel="Back">
            Back
          </FocusButton>
        </div>
        <div className="status-block">
          <h2 className="display-lg">Details unavailable</h2>
          <p className="body-lg muted">{state.message}</p>
        </div>
      </div>
    );
  }

  const d = state.details;
  const tmdbId = d.tmdbId ?? null;
  const playable = readyPlayable;
  const playTarget: PlayTarget = { item: { ...d, tmdbId }, kind: d.type === "series" ? "tv" : "movie" };
  const resumeRecord = readyResume;

  return (
    <div className="screen" aria-label="Details">
      <div className="top-bar back-row">
        <FocusButton focusId="details-back" screen="details" onClick={onBack} ariaLabel="Back">
          Back
        </FocusButton>
        <div className="spacer" />
        {playable && readyHasResume && resumeRecord && (
          <FocusButton
            focusId="details-resume"
            screen="details"
            className="btn btn-primary"
            onClick={() =>
              onPlay({ ...playTarget, season: resumeRecord.season, episode: resumeRecord.episode })
            }
            ariaLabel={`Resume ${d.title} at season ${resumeRecord.season} episode ${resumeRecord.episode}`}
          >
            Resume S{resumeRecord.season}E{resumeRecord.episode}
          </FocusButton>
        )}
        {playable && (
          <FocusButton
            focusId="details-play"
            screen="details"
            className={`btn${readyHasResume ? "" : " btn-primary"}`}
            onClick={() => onPlay(playTarget)}
            ariaLabel={`Play ${d.title}`}
          >
            {d.type === "series" ? "Episodes" : "Play"}
          </FocusButton>
        )}
      </div>
      <div className="details-layout">
        <div className="details-poster glass">
          <PosterImage src={d.posterUrl} alt={d.title} className="poster-img" />
        </div>
        <div className="details-body">
          <h1 className="display-lg">
            {d.title} {d.type === "series" && <span className="type-badge series">TV Series</span>}
          </h1>

          <div className="fact-row">
            {d.year && <span className="fact-chip">{d.year}</span>}
            <span className="fact-chip">{d.type === "series" ? "TV Show" : "Movie"}</span>
            {d.rating && <span className="fact-chip rating">★ {d.rating}/10</span>}
            {d.runtime && <span className="fact-chip">{d.runtime}</span>}
            {d.totalSeasons !== null && <span className="fact-chip">{d.totalSeasons} season{d.totalSeasons === 1 ? "" : "s"}</span>}
            {d.rated && <span className="fact-chip">Rated {d.rated}</span>}
          </div>

          {d.genres.length > 0 && (
            <div className="fact-row">
              {d.genres.map((g) => (
                <span key={g} className="fact-chip">
                  {g}
                </span>
              ))}
            </div>
          )}

          <div className="details-section">
            <h3>Plot</h3>
            <p>{d.plot ?? "No plot summary is available for this title."}</p>
          </div>

          <div className="details-section">
            <h3>Director</h3>
            <p>{d.director ?? "Not listed"}</p>
          </div>

          <div className="details-section">
            <h3>Cast</h3>
            <p>{d.cast.length > 0 ? d.cast.join(", ") : "Not listed"}</p>
          </div>

          {resumeRecord && (
            <div className="details-section">
              <h3>Progress</h3>
              <p className="muted">
                {continueLabel(resumeRecord)}
              </p>
            </div>
          )}

          {(d.language || d.country || d.awards) && (
            <div className="details-section">
              <h3>More</h3>
              <p className="muted">
                {[d.language, d.country, d.awards].filter(Boolean).join(" · ")}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

