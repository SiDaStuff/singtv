import { useCallback, useEffect, useState } from "react";
import { HomeScreen } from "./components/HomeScreen";
import { SearchScreen } from "./components/SearchScreen";
import { SettingsScreen } from "./components/SettingsScreen";
import { DetailsScreen } from "./components/DetailsScreen";
import { PlayerScreen, type PlayTarget } from "./components/PlayerScreen";
import { SportsScreen } from "./components/SportsScreen";
import { useDpad } from "./hooks/useDpad";
import { nav } from "./lib/spatialNav";
import { loadServiceConfig } from "./lib/services";
import { loadPrefs } from "./lib/prefs";
import type { Title, TitleDetails } from "./lib/models";
import type { ProgressRecord } from "./lib/progress";

type Screen = "home" | "search" | "settings" | "details" | "play" | "sports";

/** Build a playable details object from a Continue Watching record. */
function resumeTarget(rec: ProgressRecord): PlayTarget {
  // Progress ids look like "{itemId}" or "{itemId}:s{N}e{N}" for episodes.
  const baseId = rec.id.includes(":s") ? rec.id.split(":s")[0]! : rec.id;
  const item: TitleDetails = {
    id: baseId,
    imdbId: baseId.startsWith("omdb:") ? baseId.slice(5) : null,
    tmdbId: rec.tmdbId ?? null,
    title: rec.title,
    year: rec.year ?? null,
    type: rec.type === "series" ? "series" : "movie",
    posterUrl: rec.posterUrl ?? null,
    backdropUrl: null,
    rating: null,
    runtime: null,
    genres: [],
    plot: null,
    director: null,
    cast: [],
    rated: null,
    country: null,
    language: null,
    awards: null,
    seasons: null,
    totalSeasons: null,
  };
  return {
    item,
    kind: rec.type === "series" ? "tv" : "movie",
    season: rec.season,
    episode: rec.episode,
  };
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("home");
  const [selected, setSelected] = useState<Title | null>(null);
  const [detailsOrigin, setDetailsOrigin] = useState<Screen>("home");
  const [searchNonce, setSearchNonce] = useState(0);
  const [searchMounted, setSearchMounted] = useState(false);
  const [playTarget, setPlayTarget] = useState<PlayTarget | null>(null);
  const [playOrigin, setPlayOrigin] = useState<"home" | "details">("details");
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));

  // Load persisted play-service config and playback prefs once at launch.
  useEffect(() => {
    loadServiceConfig();
    loadPrefs();
  }, []);

  // Offline resilience: surface connection state and let screens retry.
  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  const openDetails = useCallback(
    (title: Title) => {
      setSelected(title);
      setDetailsOrigin(screen);
      nav.resetHistory();
      // Fresh details visit: focus defaults to Back until Play/other actions
      // are remembered for this details screen.
      nav.forgetScreen("details");
      setScreen("details");
    },
    [screen]
  );

  const openSearch = useCallback(() => {
    // Remount Search fresh, but keep it mounted while Details is open so
    // query/results/focus survive a Back from Details.
    nav.forgetScreen("search");
    setSearchNonce((n) => n + 1);
    setSearchMounted(true);
    setScreen("search");
  }, []);

  const openSettings = useCallback(() => {
    nav.resetHistory();
    setScreen("settings");
  }, []);
  const openSports = useCallback(() => {
    nav.resetHistory();
    setScreen("sports");
  }, []);
  const backFromSettings = useCallback(() => setScreen("home"), []);

  const backToHome = useCallback(() => setScreen("home"), []);
  const backFromDetails = useCallback(
    () => setScreen(detailsOrigin === "search" ? "search" : "home"),
    [detailsOrigin]
  );

  const openPlayerFromDetails = useCallback((target: PlayTarget) => {
    setPlayTarget(target);
    setPlayOrigin("details");
    nav.resetHistory();
    setScreen("play");
  }, []);

  const exitPlayer = useCallback(() => {
    // Return to whichever screen launched playback (Details → focus restored
    // to Play/Resume; Home resume → Home).
    setScreen(playOrigin === "details" && selected ? "details" : "home");
  }, [playOrigin, selected]);

  const resume = useCallback(
    (rec: ProgressRecord) => {
      setPlayTarget(resumeTarget(rec));
      setPlayOrigin("home");
      nav.resetHistory();
      setScreen("play");
    },
    []
  );

  // Global D-pad / Enter / Back handling for non-Player screens.
  // The Player screen intercepts keys itself (capture listener) and must not
  // see double handling, so the global handler is disabled there.
  useDpad({
    enabled: screen !== "play",
    onBack: () => {
      if (screen === "details") backFromDetails();
      else if (screen === "search" || screen === "settings" || screen === "sports") backToHome();
    },
  });

  return (
    <div className="app-shell">
      {!online && (
        <div className="offline-banner" role="status" aria-live="polite">
          Offline — search, details and playback need a network connection.
        </div>
      )}
      {/* Home stays mounted so scroll position, Continue Watching state and
          remembered focus survive Back navigation. */}
      <div className="screen-slot" hidden={screen !== "home"}>
        <HomeScreen
          active={screen === "home"}
          onOpenSearch={openSearch}
          onOpenSettings={openSettings}
          onOpenSports={openSports}
          onResume={resume}
          onOpenTitle={openDetails}
        />
      </div>
      {/* Search mounts once opened and stays alive while Details is on top. */}
      {searchMounted && (
        <div className="screen-slot" hidden={screen !== "search"}>
          <SearchScreen
            key={searchNonce}
            active={screen === "search"}
            onSelectTitle={openDetails}
            onBack={backToHome}
          />
        </div>
      )}
      {screen === "settings" && <SettingsScreen onBack={backFromSettings} />}
      {screen === "sports" && <SportsScreen onBack={backToHome} />}
      {screen === "details" && selected && (
        <DetailsScreen title={selected} onBack={backFromDetails} onPlay={openPlayerFromDetails} />
      )}
      {screen === "play" && playTarget && <PlayerScreen target={playTarget} onExit={exitPlayer} />}
    </div>
  );
}
