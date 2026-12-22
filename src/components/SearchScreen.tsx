import { useCallback, useEffect, useRef, useState } from "react";
import { TitleCard } from "./TitleCard";
import { FocusButton } from "./FocusButton";
import { OnScreenKeyboard } from "./OnScreenKeyboard";
import { useFocusable } from "../hooks/useFocusable";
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

const SearchIcon = () => <span aria-hidden className="search-icon">Search</span>;

// D-pad friendly year filter: recent release years as pills (no text entry).
const RECENT_YEARS = Array.from({ length: 10 }, (_, i) => String(new Date().getFullYear() - i));

export function SearchScreen({
  onSelectTitle,
  onBack,
  active = true,
}: {
  onSelectTitle: (t: Title) => void;
  onBack: () => void;
  /** False while Search is kept mounted but hidden behind Details. */
  active?: boolean;
}) {
  const [state, setState] = useState<SearchState>({ phase: "idle" });
  const [inputValue, setInputValue] = useState("");
  const [filters, setFilters] = useState<SearchFilters>({});
  const [recents, setRecents] = useState<string[]>(() => loadRecents());
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(true);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const abortRef = useRef<AbortController | null>(null);
  // Declared before useFocusRestore so the element is registered with the
  // nav engine before the restore effect tries to focus it.
  const searchInput = useFocusable({ id: "search-input", screen: "search", disabled: keyboardVisible });
  useFocusRestore("search", "search-input", active);

  const keyConfigured = hasApiKey();

  // Cleanup in-flight request on unmount.
  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const runSearch = useCallback(async (query: string, page: number, activeFilters: SearchFilters) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoadMoreError(null);
    setState((s) =>
      page === 1 ? { phase: "loading", query } : s // keep results visible while paging
    );
    try {
      const result = await searchTitles(query, page, controller.signal, activeFilters);
      if (page === 1) {
        setRecents(addRecent(query, loadRecents()));
      }
      setState((s) => {
        const prevTitles = s.phase === "results" && s.query === query ? s.titles : [];
        const merged = page === 1 ? result.titles : [...prevTitles, ...result.titles];
        if (merged.length === 0) {
          return { phase: "empty", query };
        }
        return {
          phase: "results",
          query,
          titles: merged,
          page: result.page,
          totalResults: result.totalResults,
          hasMore: result.hasMore,
        };
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      const omdbErr = err as OmdbResponseError;
      if (page > 1) {
        // Failed pagination keeps existing results and surfaces an inline retry.
        setLoadMoreError(friendlyError(omdbErr));
        return;
      }
      setState({ phase: "error", query, message: friendlyError(omdbErr) });
    }
  }, []);

  const friendlyError = (err: OmdbResponseError): string => {
    switch (err.kind) {
      case "network":
        return "Could not reach the search service. Check the network connection and try again.";
      case "api":
        return err.message || "The search service reported an error.";
      case "parse":
        return "The search service returned an unexpected response.";
      default:
        return "Something went wrong. Please try again.";
    }
  };

  // Explicit submit only — no requests on every keystroke.
  const submitSearch = useCallback(
    (override?: string) => {
      const query = (override ?? inputValue).trim();
      if (!query) return;
      if (!keyConfigured) return;
      setState({ phase: "loading", query });
      void runSearch(query, 1, filters);
    },
    [inputValue, keyConfigured, filters, runSearch]
  );

  const updateFilters = useCallback(
    (next: SearchFilters) => {
      setFilters(next);
      const query =
        state.phase === "results" || state.phase === "empty" || state.phase === "error"
          ? state.query
          : inputValue.trim();
      if (query && keyConfigured) {
        setState({ phase: "loading", query });
        void runSearch(query, 1, next);
      }
    },
    [state, inputValue, keyConfigured, runSearch]
  );

  const loadMore = useCallback(() => {
    if (state.phase !== "results" || !state.hasMore || loadingMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    void runSearch(state.query, state.page + 1, filtersRef.current).finally(() => setLoadingMore(false));
  }, [state, loadingMore, runSearch]);

  const retry = useCallback(() => {
    const query = state.phase === "error" || state.phase === "empty" ? state.query : inputValue;
    if (!query) return;
    setState({ phase: "loading", query });
    void runSearch(query, 1, filtersRef.current);
  }, [state, inputValue, runSearch]);

  const results =
    state.phase === "results"
      ? state.titles
      : [];

  // When the on-screen keyboard is open, Back (Escape) hides it instead of
  // leaving the screen; a second Back exits Search. Capture phase beats the
  // global useDpad window listener.
  useEffect(() => {
    if (!keyboardVisible || !active) return;
    function onKeyDownCapture(event: KeyboardEvent): void {
      if (isBackKey(event)) {
        event.preventDefault();
        event.stopPropagation();
        setKeyboardVisible(false);
      }
    }
    window.addEventListener("keydown", onKeyDownCapture, true);
    return () => window.removeEventListener("keydown", onKeyDownCapture, true);
  }, [keyboardVisible, active]);

  // When the keyboard hides, hand focus back to the text input.
  useEffect(() => {
    if (!keyboardVisible) nav.focus("search-input", { pushHistory: false });
  }, [keyboardVisible]);

  // When the keyboard is open, start on the first letter key — the text
  // input is read-only then, so it must not take focus.
  useEffect(() => {
    if (keyboardVisible) nav.focus("kb-q", { pushHistory: false });
  }, [keyboardVisible]);

  return (
    <div className="screen" aria-label="Search">
      <div className="top-bar">
        <div className="brand-mark">
          <span className="display-lg">
            Search <span className="brand-accent">titles</span>
          </span>
        </div>
        <div className="spacer" />
        <FocusButton focusId="search-back" screen="search" onClick={onBack} ariaLabel="Back to home">
          Back
        </FocusButton>
      </div>

      <div className={`search-box glass${searchInput.focused && !keyboardVisible ? " is-focused" : ""}`}>
        <SearchIcon />
        <input
          id="search-input"
          ref={searchInput.ref as React.RefCallback<HTMLInputElement>}
          type="text"
          placeholder="Type a movie or TV show title, then press Enter"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submitSearch();
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              setKeyboardVisible(true);
            }
          }}
          readOnly={keyboardVisible}
          aria-label="Search query"
        />
      </div>

      <div className="search-filters" role="group" aria-label="Search filters">
        <span className="muted filter-label">Type</span>
        {(["", "movie", "series"] as const).map((type) => (
          <FocusButton
            key={type || "all"}
            focusId={`search-filter-type-${type || "all"}`}
            screen="search"
            group="search-filters"
            className={`btn btn-pill${(filters.type ?? "") === type ? " is-active" : ""}`}
            onClick={() => updateFilters({ ...filters, type: type || undefined })}
            ariaLabel={`Filter type ${type || "all"}`}
          >
            {type === "" ? "All" : type === "movie" ? "Movies" : "Series"}
          </FocusButton>
        ))}
        <span className="muted filter-label">Year</span>
        <FocusButton
          focusId="search-filter-year-any"
          screen="search"
          group="search-filters"
          className={`btn btn-pill${filters.year ? "" : " is-active"}`}
          onClick={() => updateFilters({ ...filters, year: undefined })}
          ariaLabel="Filter year any"
        >
          Any
        </FocusButton>
        {RECENT_YEARS.map((year) => (
          <FocusButton
            key={year}
            focusId={`search-filter-year-${year}`}
            screen="search"
            group="search-filters"
            className={`btn btn-pill${filters.year === year ? " is-active" : ""}`}
            onClick={() => updateFilters({ ...filters, year })}
            ariaLabel={`Filter year ${year}`}
          >
            {year}
          </FocusButton>
        ))}
      </div>

      {keyboardVisible ? (
        <OnScreenKeyboard
          value={inputValue}
          onChange={setInputValue}
          onSubmit={submitSearch}
          onExit={() => setKeyboardVisible(false)}
          disabled={state.phase === "loading"}
        />
      ) : (
        <div className="kb-closed">
          <FocusButton
            focusId="search-submit"
            screen="search"
            className="btn btn-primary"
            onClick={() => submitSearch()}
            disabled={!inputValue.trim() || state.phase === "loading"}
            ariaLabel="Search"
          >
            Search
          </FocusButton>
          <FocusButton
            focusId="kb-open"
            screen="search"
            className="btn btn-pill"
            onClick={() => setKeyboardVisible(true)}
            ariaLabel="Show on-screen keyboard"
          >
            ⌨ Keyboard
          </FocusButton>
          {platform.isAndroid && (
            <FocusButton
              focusId="kb-system"
              screen="search"
              className="btn btn-pill"
              onClick={() => {
                nav.focus("search-input", { pushHistory: false });
                platform.showKeyboard();
              }}
              ariaLabel="Open system keyboard"
            >
              ⌨ System keyboard
            </FocusButton>
          )}
        </div>
      )}

      {!keyConfigured && (
        <div className="status-block">
          <h2 className="display-lg">Search unavailable</h2>
          <p className="body-lg muted">
            No OMDb API key is configured. Set <code>VITE_OMDB_API_KEY</code> when building — see README.
          </p>
        </div>
      )}

      {keyConfigured && state.phase === "idle" && (
        <div className="status-block">
          <p className="body-lg muted">
            Type a title and press Enter to search. Press the down arrow to leave the search field.
          </p>
          {recents.length > 0 && (
            <div className="recent-searches" role="group" aria-label="Recent searches">
              <span className="muted filter-label">Recent</span>
              <div className="recent-list">
                {recents.map((q, i) => (
                  <span className="recent-chip" key={q}>
                    <FocusButton
                      focusId={`search-recent-${i}`}
                      screen="search"
                      group="recent-searches"
                      className="btn btn-pill"
                      onClick={() => {
                        setInputValue(q);
                        submitSearch(q);
                      }}
                      ariaLabel={`Search ${q} again`}
                    >
                      {q}
                    </FocusButton>
                  </span>
                ))}
                <FocusButton
                  focusId="search-recent-clear"
                  screen="search"
                  group="recent-searches"
                  className="btn btn-pill"
                  onClick={() => {
                    clearRecents();
                    setRecents([]);
                  }}
                  ariaLabel="Clear recent searches"
                >
                  Clear
                </FocusButton>
              </div>
            </div>
          )}
        </div>
      )}

      {keyConfigured && state.phase === "loading" && (
        <div className="status-block" role="status">
          <div className="spinner" aria-hidden />
          <p className="body-lg muted">Searching for “{state.query}”…</p>
        </div>
      )}

      {keyConfigured && state.phase === "empty" && (
        <div className="status-block">
          <h2 className="display-lg">No results</h2>
          <p className="body-lg muted">Nothing matched “{state.query}”. Check the spelling or try different words.</p>
          <FocusButton focusId="search-retry" screen="search" onClick={retry} ariaLabel="Try another search">
            Try another search
          </FocusButton>
        </div>
      )}

      {keyConfigured && state.phase === "error" && (
        <div className="status-block">
          <h2 className="display-lg">Search failed</h2>
          <p className="body-lg muted">{state.message}</p>
          <FocusButton focusId="search-retry" screen="search" onClick={retry} ariaLabel="Retry search">
            Retry
          </FocusButton>
        </div>
      )}

      {keyConfigured && state.phase === "results" && (
        <>
          <p className="muted search-hint">
            {state.totalResults} result{state.totalResults === 1 ? "" : "s"} for “{state.query}”
          </p>
          <div className="result-grid" role="list">
            {results.map((title) => (
              <TitleCard
                key={title.id}
                title={title}
                focusId={`search-${title.id}`}
                screen="search"
                group="search-grid"
                onSelect={onSelectTitle}
              />
            ))}
          </div>
          {loadMoreError && (
            <p className="body-sm muted load-more-error" role="alert">
              {loadMoreError}
            </p>
          )}
          {state.hasMore && (
            <div className="load-more-row">
              <FocusButton
                focusId="search-load-more"
                screen="search"
                onClick={loadMore}
                disabled={loadingMore}
                ariaLabel="Load more results"
              >
                {loadingMore ? "Loading…" : `Load more (page ${state.page + 1})`}
              </FocusButton>
            </div>
          )}
        </>
      )}

      <div className="hint-bar">
        <span>
          <span className="key">Enter</span>Type / Submit
        </span>
        <span>
          <span className="key">Esc</span>Back
        </span>
      </div>
    </div>
  );
}

