import { useEffect, useState } from "react";
import { FocusButton } from "./FocusButton";
import { BackdropImage } from "./TitleCard";
import { Logo } from "./Logo";
import { useFocusable } from "../hooks/useFocusable";
import { useFocusRestore } from "../hooks/useFocusRestore";
import { hasApiKey } from "../lib/omdb";
import { nav } from "../lib/spatialNav";
import {
  recentlyWatched,
  continueLabel,
  removeWatchedTitle,
  type ProgressRecord,
} from "../lib/progress";

interface HomeScreenProps {
  /** True while Home is the visible screen (kept mounted across navigation). */
  active: boolean;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  onOpenSports: () => void;
  /** Resumes playback for a progress record. */
  onResume: (record: ProgressRecord) => void;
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
        aria-label={`${record.completed ? "Watch again" : "Resume"} ${record.title}`}
      >
        <BackdropImage src={record.posterUrl ?? null} alt={record.title} />
        <div className="t">{record.title}</div>
        <div className="s muted">{record.completed ? "Watched" : record.watched < 60 ? "Just started" : continueLabel(record)}</div>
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
        aria-label={`Remove ${record.title} from Recently watched`}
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
}: HomeScreenProps) {
  useFocusRestore("home", "home-search", active);

  const [cw, setCw] = useState<ProgressRecord[]>(() => recentlyWatched());
  useEffect(() => {
    if (active) setCw(recentlyWatched());
  }, [active]);

  return (
    <div className="screen home-screen" aria-label="Home">
      <div className="top-bar">
        <Logo size={36} />
        <div className="spacer" />
        {!hasApiKey() && <span className="demo-banner">Demo mode</span>}
        <FocusButton focusId="home-search" screen="home" className="btn nav-link"
          onClick={onOpenSearch} ariaLabel="Search titles">Search</FocusButton>
        <FocusButton
          focusId="home-sports"
          screen="home"
          className="btn nav-link"
          onClick={onOpenSports}
          ariaLabel="Live sports"
        >
          Sports
        </FocusButton>
        <FocusButton
          focusId="home-settings"
          screen="home"
          className="btn nav-link"
          onClick={onOpenSettings}
          ariaLabel="Settings"
        >
          Settings
        </FocusButton>
      </div>
      <div className="home-content">
      {cw.length > 0 ? (
        <section className="row-section" aria-label="Recently watched">
          <div className="row-header">
            <h2 className="title-md">Recently watched</h2>
          </div>
          <div className="row-scroller">
            {cw.map((rec) => (
              <ContinueCard
                key={rec.id}
                record={rec}
                onResume={onResume}
                onRemove={(id) => {
                  removeWatchedTitle(id);
                  const next = recentlyWatched();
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
        <section className="home-history-empty" aria-label="Recently watched">
          <h1 className="display-lg">Your next watch starts here</h1>
          <p className="muted">Search for a movie or TV show. Your recently watched titles will appear here.</p>
          <FocusButton focusId="home-start-search" screen="home" className="btn btn-primary"
            onClick={onOpenSearch}>Find something to watch</FocusButton>
        </section>
      )}
      </div>
    </div>
  );
}
