import { useCallback, useEffect, useRef, useState } from "react";
import { TitleCard } from "./TitleCard";
import { FocusButton } from "./FocusButton";
import { OnScreenKeyboard } from "./OnScreenKeyboard";
import { useFocusable } from "../hooks/useFocusable";
import { useFocusRestore } from "../hooks/useFocusRestore";
import { nav } from "../lib/spatialNav";
import { searchTitles, hasApiKey } from "../lib/omdb";
import type { Title, OmdbResponseError } from "../lib/models";

type SearchState =
  | { phase: "idle" }
  | { phase: "loading"; query: string }
  | { phase: "results"; query: string; titles: Title[]; page: number; totalResults: number; hasMore: boolean }
  | { phase: "empty"; query: string }
  | { phase: "error"; query: string; message: string };

const SearchIcon = () => <span aria-hidden className="search-icon">Search</span>;

export function SearchScreen({ onSelectTitle, onBack }: { onSelectTitle: (t: Title) => void; onBack: () => void }) {
  const [state, setState] = useState<SearchState>({ phase: "idle" });
  const [inputValue, setInputValue] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(true);
  const abortRef = useRef<AbortController | null>(null);
  const submitTimer = useRef<number | null>(null);
  // Declared before useFocusRestore so the element is registered with the
  // nav engine before the restore effect tries to focus it.
  const searchInput = useFocusable({ id: "search-input", screen: "search", disabled: keyboardVisible });
  useFocusRestore("search", "search-input");

  const keyConfigured = hasApiKey();

  // Cleanup in-flight request on unmount.
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (submitTimer.current !== null) window.clearTimeout(submitTimer.current);
    };
  }, []);

  const runSearch = useCallback(async (query: string, page: number) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setState((s) =>
      page === 1 ? { phase: "loading", query } : s // keep results visible while paging
    );
    try {
      const result = await searchTitles(query, page, controller.signal);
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
        // Failed pagination keeps existing results; surface error only for page 1.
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
  const submitSearch = useCallback(() => {
    const query = inputValue.trim();
    if (!query) return;
    if (!keyConfigured) return;
    setState({ phase: "loading", query });
    void runSearch(query, 1);
  }, [inputValue, keyConfigured, runSearch]);

  const loadMore = useCallback(() => {
    if (state.phase !== "results" || !state.hasMore || loadingMore) return;
    setLoadingMore(true);
    void runSearch(state.query, state.page + 1).finally(() => setLoadingMore(false));
  }, [state, loadingMore, runSearch]);

  const retry = useCallback(() => {
    const query = state.phase === "error" || state.phase === "empty" ? state.query : inputValue;
    if (!query) return;
    setState({ phase: "loading", query });
    void runSearch(query, 1);
  }, [state, inputValue, runSearch]);

  const results =
    state.phase === "results"
      ? state.titles
      : [];

  // When the on-screen keyboard is open, Back (Escape) hides it instead of
  // leaving the screen; a second Back exits Search. Capture phase beats the
  // global useDpad window listener.
  useEffect(() => {
    if (!keyboardVisible) return;
    function onKeyDownCapture(event: KeyboardEvent): void {
      if (event.key === "Escape" || event.keyCode === 27) {
        event.preventDefault();
        event.stopPropagation();
        setKeyboardVisible(false);
      }
    }
    window.addEventListener("keydown", onKeyDownCapture, true);
    return () => window.removeEventListener("keydown", onKeyDownCapture, true);
  }, [keyboardVisible]);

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
            focusId="kb-open"
            screen="search"
            className="btn btn-pill"
            onClick={() => setKeyboardVisible(true)}
            ariaLabel="Show on-screen keyboard"
          >
            ⌨ Keyboard
          </FocusButton>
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

