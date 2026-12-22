import { useCallback, useEffect, useRef, useState } from "react";
import { TitleCard } from "./TitleCard";
import { FocusButton } from "./FocusButton";
import { OnScreenKeyboard } from "./OnScreenKeyboard";
import { useFocusRestore } from "../hooks/useFocusRestore";
import { nav } from "../lib/spatialNav";
import { searchTitles, hasApiKey, type SearchFilters } from "../lib/omdb";
import { addRecent, clearRecents, loadRecents } from "../lib/searchRecents";
import { platform } from "../lib/platform";
import { isBackKey } from "../lib/keys";
import type { Title, OmdbResponseError } from "../lib/models";

type SearchState =
  | { phase: "idle" }
  | { phase: "loading"; query: string }
  | { phase: "results"; query: string; titles: Title[]; page: number; totalResults: number; hasMore: boolean }
  | { phase: "empty"; query: string }
  | { phase: "error"; query: string; message: string };

function friendlyError(err: OmdbResponseError): string {
  if (err.kind === "network") return "Could not reach search. Check your connection and try again.";
  if (err.kind === "api") return err.message || "Search is unavailable right now.";
  return "Search failed. Please try again.";
}

export function SearchScreen({ onSelectTitle, onBack, active = true }: {
  onSelectTitle: (title: Title) => void;
  onBack: () => void;
  active?: boolean;
}) {
  const [state, setState] = useState<SearchState>({ phase: "idle" });
  const [inputValue, setInputValue] = useState("");
  const [filters, setFilters] = useState<SearchFilters>({});
  const [recents, setRecents] = useState(() => loadRecents());
  const [keyboardVisible, setKeyboardVisible] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const focusResultsRef = useRef(false);
  const keyConfigured = hasApiKey();

  useFocusRestore("search", keyboardVisible ? "kb-a" : "search-edit", active);
  useEffect(() => () => abortRef.current?.abort(), []);

  const runSearch = useCallback(async (query: string, page: number, activeFilters: SearchFilters) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoadMoreError(null);
    if (page === 1) setState({ phase: "loading", query });
    try {
      const result = await searchTitles(query, page, controller.signal, activeFilters);
      if (controller.signal.aborted) return;
      if (page === 1) setRecents(addRecent(query, loadRecents()));
      setState((previous) => {
        const existing = page > 1 && previous.phase === "results" && previous.query === query
          ? previous.titles : [];
        const titles = [...existing, ...result.titles];
        if (!titles.length) return { phase: "empty", query };
        return { phase: "results", query, titles, page: result.page,
          totalResults: result.totalResults, hasMore: result.hasMore };
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = friendlyError(error as OmdbResponseError);
      if (page > 1) setLoadMoreError(message);
      else setState({ phase: "error", query, message });
    }
  }, []);

  const closeKeyboard = useCallback(() => {
    platform.dismissKeyboard();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    focusResultsRef.current = true;
    setKeyboardVisible(false);
  }, []);

  const submitSearch = useCallback((override?: string, nextFilters = filters) => {
    const query = (override ?? inputValue).trim();
    if (!query || !keyConfigured) return;
    closeKeyboard();
    void runSearch(query, 1, nextFilters);
  }, [inputValue, keyConfigured, filters, closeKeyboard, runSearch]);

  const openKeyboard = useCallback(() => {
    focusResultsRef.current = false;
    setKeyboardVisible(true);
  }, []);

  // Submit dismisses both keyboards; Select then opens the first result.
  useEffect(() => {
    if (!active) return;
    if (keyboardVisible) {
      nav.focus("kb-a", { pushHistory: false });
      return;
    }
    if (!focusResultsRef.current) return;
    const focusId = state.phase === "results" ? `search-${state.titles[0]!.id}`
      : state.phase === "error" ? "search-retry" : "search-edit";
    if (nav.focus(focusId, { pushHistory: false }) && state.phase !== "loading") {
      focusResultsRef.current = false;
    }
  }, [keyboardVisible, state, active]);

  useEffect(() => {
    if (!active || !keyboardVisible) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Backspace" && isBackKey(event)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeKeyboard();
        return;
      }
      // Physical keyboards can type without opening Fire TV's system IME.
      const focused = document.activeElement;
      if (focused instanceof HTMLInputElement && !focused.readOnly) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key.length === 1 || event.key === "Backspace") {
        event.preventDefault();
        event.stopImmediatePropagation();
        setInputValue((value) => event.key === "Backspace" ? value.slice(0, -1) : value + event.key);
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [active, keyboardVisible, closeKeyboard]);

  const loadMore = () => {
    if (state.phase !== "results" || !state.hasMore || loadingMore) return;
    setLoadingMore(true);
    void runSearch(state.query, state.page + 1, filters).finally(() => setLoadingMore(false));
  };

  return (
    <div className="screen search-screen" aria-label="Search">
      <div className="top-bar">
        <h1 className="display-lg">Search</h1>
        <div className="spacer" />
        <FocusButton focusId="search-back" screen="search" onClick={onBack} ariaLabel="Back to home">Back</FocusButton>
      </div>
      <div className={`search-layout${keyboardVisible ? " is-editing" : ""}`}>
        {keyboardVisible && (
          <aside className="search-entry" aria-label="Enter a title">
            <label className="search-box">
              <span className="sr-only">Movie or TV show</span>
              <input type="search" placeholder="Movie or TV show" aria-label="Search query"
                value={inputValue} onChange={(event) => setInputValue(event.target.value)}
                readOnly={platform.isAndroid} inputMode={platform.isAndroid ? "none" : "search"}
                enterKeyHint="search" autoComplete="off" autoCapitalize="none" tabIndex={-1}
                onKeyDown={(event) => {
                  if (event.key === "Enter") { event.preventDefault(); submitSearch(); }
                }} />
            </label>
            <OnScreenKeyboard value={inputValue} onChange={setInputValue}
              onSubmit={submitSearch} disabled={!keyConfigured} />
          </aside>
        )}
        <section className="search-results" aria-label="Search results" aria-busy={state.phase === "loading"}>
          {!keyboardVisible && (
            <div className="search-summary">
              <h2 className="title-md">{state.phase === "idle" ? "Find something to watch" : `“${state.query}”`}</h2>
              <FocusButton focusId="search-edit" screen="search" onClick={openKeyboard}>Edit search</FocusButton>
            </div>
          )}
          {!keyboardVisible && state.phase !== "idle" && (
            <div className="search-filters" role="group" aria-label="Search filters">
              {(["", "movie", "series"] as const).map((type) => (
                <FocusButton key={type || "all"} focusId={`search-filter-${type || "all"}`}
                  screen="search" group="search-filters"
                  className={`btn${(filters.type ?? "") === type ? " is-active" : ""}`}
                  onClick={() => {
                    const next = { type: type || undefined };
                    setFilters(next);
                    submitSearch(state.query, next);
                  }}>
                  {type === "" ? "All" : type === "movie" ? "Movies" : "TV shows"}
                </FocusButton>
              ))}
            </div>
          )}
          <div className="search-results-scroll">
            {!keyConfigured ? (
              <div className="search-message"><h2 className="title-md">Search unavailable</h2>
                <p className="muted">Configure your movie data service to search for titles.</p></div>
            ) : state.phase === "idle" ? (
              <div className="search-message">
                <h2 className="title-md">Find your next watch</h2>
                <p className="muted">Enter a movie or TV show, then choose Search.</p>
                {recents.length > 0 && (
                  <div className="recent-searches">
                    <h3 className="title-md">Recent searches</h3>
                    <div className="recent-list">
                      {recents.map((query, index) => (
                        <FocusButton key={query} focusId={`search-recent-${index}`} screen="search"
                          group="recent-searches" onClick={() => { setInputValue(query); submitSearch(query); }}>{query}</FocusButton>
                      ))}
                      <FocusButton focusId="search-recent-clear" screen="search"
                        onClick={() => { clearRecents(); setRecents([]); }}>Clear history</FocusButton>
                    </div>
                  </div>
                )}
              </div>
            ) : state.phase === "loading" ? (
              <div className="search-message" role="status"><p className="muted">Searching…</p></div>
            ) : state.phase === "error" ? (
              <div className="search-message" role="alert"><h2 className="title-md">Search unavailable</h2>
                <p className="muted">{state.message}</p>
                <FocusButton focusId="search-retry" screen="search" onClick={() => submitSearch(state.query)}>Retry</FocusButton>
              </div>
            ) : state.phase === "empty" ? (
              <div className="search-message"><h2 className="title-md">No matches</h2>
                <p className="muted">Try a different title or choose All above.</p></div>
            ) : (
              <>
                <p className="muted search-count">{state.totalResults} result{state.totalResults === 1 ? "" : "s"}</p>
                <div className="result-grid" role="list">
                  {state.titles.map((title) => (
                    <TitleCard key={title.id} title={title} focusId={`search-${title.id}`}
                      screen="search" group="search-grid" onSelect={onSelectTitle} />
                  ))}
                </div>
                {loadMoreError && <p className="muted" role="alert">{loadMoreError}</p>}
                {state.hasMore && (
                  <div className="load-more-row">
                    <FocusButton focusId="search-load-more" screen="search" onClick={loadMore} disabled={loadingMore}>
                      {loadingMore ? "Loading…" : "Load more"}
                    </FocusButton>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
