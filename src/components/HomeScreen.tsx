import { useEffect, useState } from "react";
import { FocusButton } from "./FocusButton";
import { BackdropImage } from "./TitleCard";
import { Logo } from "./Logo";
import { useFocusable } from "../hooks/useFocusable";
import { useFocusRestore } from "../hooks/useFocusRestore";
import { hasApiKey } from "../lib/omdb";
import { nav } from "../lib/spatialNav";
import {
  continueWatching,
  continueLabel,
  removeProgress,
  type ProgressRecord,
} from "../lib/progress";
import { DiscoveryRows } from "./DiscoveryRows";
import type { Title } from "../lib/models";

interface HomeScreenProps {
  /** True while Home is the visible screen (kept mounted across navigation). */
  active: boolean;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  onOpenSports: () => void;
  /** Resumes playback for a progress record. */
  onResume: (record: ProgressRecord) => void;
  /** Opens Details for a discovery-row title. */
  onOpenTitle: (title: Title) => void;
}

function ContinueCard({
  record,
  onResume,
  onRemove,
}: {
  record: ProgressRecord;
  onResume: (r: ProgressRecord) => void;
  onRemove: (id: string) => void;
}) {
  const { ref, focused } = useFocusable({ id: `cw-${record.id}`, screen: "home", group: "home-cw" });
  const remove = useFocusable({
    id: `cw-remove-${record.id}`,
    screen: "home",
    group: "home-cw",
  });
  const pct =
    record.duration != null && record.duration > 0
      ? Math.min(100, Math.round((record.watched / record.duration) * 100))
      : null;
  return (
    <div className="cw-item">
      <button
        ref={ref as React.RefCallback<HTMLButtonElement>}
        className={`cw-card glass focusable focus-scale${focused ? " is-focused" : ""}`}
        onClick={() => onResume(record)}
        aria-label={`Continue ${record.title}`}
      >
        <BackdropImage src={record.posterUrl ?? null} alt={record.title} />
        <div className="t">{record.title}</div>
        <div className="s muted">{continueLabel(record)}</div>
        {pct != null && (
          <div className="cw-progress">
            <div className="cw-progress-fill" style={{ width: `${pct}%` }} />
          </div>
        )}
      </button>
      <button
        ref={remove.ref as React.RefCallback<HTMLButtonElement>}
        className={`cw-remove focusable${remove.focused ? " is-focused" : ""}`}
        onClick={() => onRemove(record.id)}
        aria-label={`Remove ${record.title} from Continue Watching`}
      >
        ✕
      </button>
    </div>
  );
}

export function HomeScreen({
  active,
  onOpenSearch,
  onOpenSettings,
  onOpenSports,
  onResume,
  onOpenTitle,
}: HomeScreenProps) {
  useFocusRestore("home", "home-search", active);

  const [cw, setCw] = useState<ProgressRecord[]>(() => continueWatching());
  useEffect(() => {
    if (active) setCw(continueWatching());
  }, [active]);

  return (
    <div className="screen" aria-label="Home">
      <div className="top-bar">
        <Logo size={40} tagline="Discovery" />
        <div className="spacer" />
        {!hasApiKey() && <span className="demo-banner">Demo mode</span>}
        <FocusButton
          focusId="home-sports"
          screen="home"
          className="btn btn-pill"
          onClick={onOpenSports}
          ariaLabel="Live sports"
        >
          Sports
        </FocusButton>
        <FocusButton
          focusId="home-settings"
          screen="home"
          className="btn btn-pill"
          onClick={onOpenSettings}
          ariaLabel="Settings"
        >
          Settings
        </FocusButton>
        <FocusButton
          focusId="home-search"
          screen="home"
          className="btn btn-pill"
          onClick={onOpenSearch}
          ariaLabel="Search titles"
        >
          Search
        </FocusButton>
      </div>

      {cw.length > 0 ? (
        <section className="row-section" aria-label="Continue watching">
          <div className="row-header">
            <h2 className="title-md">Continue Watching</h2>
          </div>
          <div className="row-scroller">
            {cw.map((rec) => (
              <ContinueCard
                key={rec.id}
                record={rec}
                onResume={onResume}
                onRemove={(id) => {
                  removeProgress(id);
                  const next = continueWatching();
                  setCw(next);
                  // Keep focus in the row (or fall back to Search) after the
                  // focused remove button disappears.
                  window.setTimeout(() => {
                    if (next[0]) nav.focus(`cw-${next[0].id}`, { pushHistory: false });
                    else nav.focus("home-search", { pushHistory: false });
                  }, 0);
                }}
              />
            ))}
          </div>
        </section>
      ) : (
        <div className="home-empty">
          <p className="body-lg muted">
            Search for a movie or TV show to get started.
          </p>
        </div>
      )}

      {/* Discovery rows (Trending via TMDB when configured, Featured picks via
          OMDb otherwise) — gives Home real content beyond Continue Watching. */}
      <DiscoveryRows active={active} onSelectTitle={onOpenTitle} />

      <div className="hint-bar">
        <span>
          <span className="key">Enter</span>Select
        </span>
        <span>
          <span className="key">Esc</span>Back
        </span>
      </div>
    </div>
  );
}
