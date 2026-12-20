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
import type { Title } from "./lib/models";

type Screen = "home" | "search" | "settings" | "details" | "play" | "sports";

export default function App() {
  const [screen, setScreen] = useState<Screen>("home");
  const [selected, setSelected] = useState<Title | null>(null);
  const [detailsOrigin, setDetailsOrigin] = useState<Screen>("home");
  const [searchNonce, setSearchNonce] = useState(0);
  const [playTarget, setPlayTarget] = useState<PlayTarget | null>(null);

  // Load the persisted play-service config once at launch.
  useEffect(() => {
    loadServiceConfig();
  }, []);

  // Home keeps its focus/scroll state across back-navigation: when returning,
  // useFocusRestore re-focuses the remembered element and the browser scrolls
  // it into view. Details remounts fresh each time.
  const openDetails = useCallback((title: Title) => {
    setSelected(title);
    setDetailsOrigin(screen);
    nav.resetHistory();
    setScreen("details");
  }, [screen]);

  const openSearch = useCallback(() => {
    setSearchNonce((n) => n + 1); // remount Search fresh but keep Home mounted state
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

  const openPlayer = useCallback((target: PlayTarget) => {
    setPlayTarget(target);
    nav.resetHistory();
    setScreen("play");
  }, []);

  const exitPlayer = useCallback(() => {
    setScreen("details"); // Player always returns to Details with focus restore
  }, []);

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
      {screen === "home" && (
        <HomeScreen
          onOpenSearch={openSearch}
          onOpenSettings={openSettings}
          onOpenSports={openSports}
          onResume={(rec) => {
            // Progress ids look like "{itemId}" or "{itemId}:s{N}e{N}" for episodes.
            const baseId = rec.id.includes(":s") ? rec.id.split(":s")[0]! : rec.id;
            const item: Title = {
              id: baseId,
              imdbId: baseId.startsWith("omdb:") ? baseId.slice(5) : null,
              title: rec.title,
              year: null,
              type: rec.type === "series" ? "series" : "movie",
              posterUrl: null,
              backdropUrl: null,
              rating: null,
              runtime: null,
              genres: [],
              plot: null,
              director: null,
              cast: [],
            };
            openDetails(item);
          }}
        />
      )}
      {screen === "search" && <SearchScreen key={searchNonce} onSelectTitle={openDetails} onBack={backToHome} />}
      {screen === "settings" && <SettingsScreen onBack={backFromSettings} />}
      {screen === "sports" && <SportsScreen onBack={backToHome} />}
      {screen === "details" && selected && (
        <DetailsScreen title={selected} onBack={backFromDetails} onPlay={openPlayer} />
      )}
      {screen === "play" && playTarget && <PlayerScreen target={playTarget} onExit={exitPlayer} />}
    </div>
  );
}
