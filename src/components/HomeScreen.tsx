import { FocusButton } from "./FocusButton";
import { BackdropImage } from "./TitleCard";
import { Logo } from "./Logo";
import { useFocusable } from "../hooks/useFocusable";
import { useFocusRestore } from "../hooks/useFocusRestore";
import { hasApiKey } from "../lib/omdb";
import { continueWatching, continueLabel, type ProgressRecord } from "../lib/progress";

interface HomeScreenProps {
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  onOpenSports: () => void;
  /** Resumes playback for a progress record. */
  onResume: (record: ProgressRecord) => void;
}

function ContinueCard({
  record,
  onResume,
}: {
  record: ProgressRecord;
  onResume: (r: ProgressRecord) => void;
}) {
  const { ref, focused } = useFocusable({ id: `cw-${record.id}`, screen: "home", group: "home-cw" });
  // Progress records carry no artwork; the backdrop renders the styled
  // gradient tile unless a future source provides one.
  const pct =
    record.duration != null && record.duration > 0
      ? Math.min(100, Math.round((record.watched / record.duration) * 100))
      : null;
  return (
    <button
      ref={ref as React.RefCallback<HTMLButtonElement>}
      className={`cw-card glass focusable focus-scale${focused ? " is-focused" : ""}`}
      onClick={() => onResume(record)}
      aria-label={`Continue ${record.title}`}
    >
      <BackdropImage src={null} alt={record.title} />
      <div className="t">{record.title}</div>
      <div className="s muted">{continueLabel(record)}</div>
      {pct != null && (
        <div className="cw-progress">
          <div className="cw-progress-fill" style={{ width: `${pct}%` }} />
        </div>
      )}
    </button>
  );
}

export function HomeScreen({ onOpenSearch, onOpenSettings, onOpenSports, onResume }: HomeScreenProps) {
  useFocusRestore("home", "home-search");

  const cw = continueWatching();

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
              <ContinueCard key={rec.id} record={rec} onResume={onResume} />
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
