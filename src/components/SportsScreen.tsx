import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FocusButton } from "./FocusButton";
import { useFocusable } from "../hooks/useFocusable";
import { useFocusRestore } from "../hooks/useFocusRestore";
import { nav } from "../lib/spatialNav";

type Source = { quality: string; url: string; live: boolean };
type Stream = {
  name: string;
  category: string;
  league?: string;
  stream_key: string;
  match_timestamp?: number;
  thumbnail_url?: string;
  iframe: string;
  additional_sources?: Source[];
  viewers?: number;
};

const API = "https://streamfree.top/api/v1";
const categories = ["all", "soccer", "basketball", "hockey", "combat", "baseball", "football", "racing", "tennis", "cricket"];
const cache = new Map<string, { expires: number; streams: Stream[] }>();
const CACHE_MS = 60_000;
const FETCH_TIMEOUT_MS = 10_000;

function StreamCard({ stream, selected, onSelect }: { stream: Stream; selected: boolean; onSelect: () => void }) {
  const { ref, focused } = useFocusable({
    id: `sports-stream-${stream.stream_key}`,
    screen: "sports",
    group: "sports-streams",
  });
  return (
    <button
      ref={ref as React.RefCallback<HTMLButtonElement>}
      className={`sports-event focusable${selected || focused ? " is-focused" : ""}`}
      onClick={onSelect}
      aria-label={`Watch ${stream.name}`}
    >
      <div>
        <strong>{stream.name}</strong>
        <span className="muted">{stream.league || stream.category}</span>
      </div>
      <span className="live-dot">LIVE</span>
    </button>
  );
}

export function SportsScreen({ onBack }: { onBack: () => void }) {
  const [category, setCategory] = useState("all");
  const [streams, setStreams] = useState<Stream[]>([]);
  const [selected, setSelected] = useState<Stream | null>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [watching, setWatching] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  useFocusRestore("sports", "sports-category-all");

  useEffect(() => {
    let cancelled = false;
    const cached = cache.get(category);
    if (cached && cached.expires > Date.now()) {
      setStreams(cached.streams);
      setSelected((current) =>
        current && cached.streams.some((item) => item.stream_key === current.stream_key)
          ? current
          : cached.streams[0] ?? null
      );
      setLoading(false);
      setError(null);
      return;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    setLoading(true);
    setError(null);
    fetch(`${API}/streams${category === "all" ? "" : `?category=${encodeURIComponent(category)}`}`, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    })
      .then((response) => {
        if (!response.ok) throw new Error(`Request failed (${response.status})`);
        return response.json();
      })
      .then((data) => {
        const next = Array.isArray(data.streams) ? (data.streams as Stream[]) : [];
        cache.set(category, { expires: Date.now() + CACHE_MS, streams: next });
        if (!cancelled) {
          setStreams(next);
          setSelected((current) =>
            current && next.some((item) => item.stream_key === current.stream_key) ? current : next[0] ?? null
          );
        }
      })
      .catch((reason) => {
        if (cancelled) return;
        if (reason instanceof DOMException && reason.name === "AbortError") {
          setError("The live sports service timed out. Check your connection and try again.");
        } else {
          setError(reason instanceof Error ? reason.message : "Unable to load live sports");
        }
      })
      .finally(() => {
        window.clearTimeout(timeout);
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [category, retryNonce]);

  // Focus Retry when the request fails.
  useEffect(() => {
    if (!loading && error) nav.focus("sports-retry", { pushHistory: false });
  }, [loading, error]);

  const sources = useMemo<Source[]>(
    () =>
      selected
        ? [{ quality: "Main", url: selected.iframe, live: true }, ...(selected.additional_sources ?? [])].filter(
            (item) => item.live
          )
        : [],
    [selected]
  );
  useEffect(() => setSource(sources[0] ?? null), [sources]);

  const watch = useCallback((stream: Stream) => {
    setSelected(stream);
    setSource({ quality: "Main", url: stream.iframe, live: true });
    setWatching(true);
  }, []);

  useEffect(() => {
    if (!watching) return;
    const focusPlayer = window.setTimeout(() => nav.focus("sports-player-back", { pushHistory: false }), 0);
    const keepFocusOutOfEmbed = () => {
      if (document.activeElement instanceof HTMLIFrameElement) {
        nav.focus("sports-player-back", { pushHistory: false });
      }
    };
    document.addEventListener("focusin", keepFocusOutOfEmbed, true);
    const timer = window.setInterval(keepFocusOutOfEmbed, 500);
    return () => {
      window.clearTimeout(focusPlayer);
      document.removeEventListener("focusin", keepFocusOutOfEmbed, true);
      window.clearInterval(timer);
    };
  }, [watching]);

  // While fullscreen playback is open, keep D-pad input inside its overlay
  // (so focus never escapes into the embed or the list behind it); Back
  // leaves playback before leaving the Sports screen.
  useEffect(() => {
    if (!watching) return;
    const controls = ["sports-player-back"];
    if (sources.length > 1) controls.push("sports-player-source");
    controls.push("sports-player-fullscreen");
    function onKeyDown(event: KeyboardEvent): void {
      const isBack = event.key === "Escape" || event.keyCode === 27;
      if (!isBack && !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter", " "].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (isBack) {
        setWatching(false);
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        nav.currentElement()?.click();
        return;
      }
      const current = nav.current() ?? controls[0]!;
      const index = Math.max(0, controls.indexOf(current));
      if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        nav.focus(controls[Math.max(0, index - 1)]!, { pushHistory: false });
      } else if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        nav.focus(controls[Math.min(controls.length - 1, index + 1)]!, { pushHistory: false });
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [watching, sources.length]);

  return (
    <div className="screen sports-screen" aria-label="Live sports">
      <div className="top-bar">
        <FocusButton focusId="sports-back" screen="sports" className="btn btn-pill" onClick={onBack} ariaLabel="Back">
          Back
        </FocusButton>
        <div>
          <div className="display-lg">
            Live <span className="brand-accent">Sports</span>
          </div>
          <div className="muted">Currently live</div>
        </div>
      </div>
      <div className="sports-categories">
        {categories.map((item) => (
          <FocusButton
            key={item}
            focusId={`sports-category-${item}`}
            screen="sports"
            group="sports-categories"
            className={`btn btn-pill${category === item ? " is-active" : ""}`}
            onClick={() => setCategory(item)}
            ariaLabel={`Filter ${item}`}
          >
            {item[0]!.toUpperCase() + item.slice(1)}
          </FocusButton>
        ))}
      </div>
      <div className="sports-layout">
        <div className="sports-list glass">
          {loading && (
            <div className="status-block" role="status">
              <div className="spinner" aria-hidden />
              <p className="muted">Checking live events…</p>
            </div>
          )}
          {!loading && error && (
            <div className="status-block">
              <p className="body-lg muted">{error}</p>
              <FocusButton focusId="sports-retry" screen="sports" onClick={() => setRetryNonce((n) => n + 1)}>
                Retry
              </FocusButton>
            </div>
          )}
          {!loading && !error && streams.length === 0 && (
            <div className="status-block">
              <p className="body-lg muted">No live events in this category.</p>
            </div>
          )}
          {!loading &&
            !error &&
            streams.map((stream) => (
              <StreamCard
                key={stream.stream_key}
                stream={stream}
                selected={selected?.stream_key === stream.stream_key}
                onSelect={() => watch(stream)}
              />
            ))}
        </div>
        <div className="sports-player-preview glass">
          {selected ? (
            <div className="status-block">
              <h2 className="title-md">{selected.name}</h2>
              <p className="muted">
                {selected.league || selected.category}
                {typeof selected.viewers === "number" ? ` · ${selected.viewers.toLocaleString()} watching` : ""}
              </p>
              <FocusButton
                focusId="sports-watch"
                screen="sports"
                className="btn btn-primary"
                onClick={() => watch(selected)}
              >
                Watch live
              </FocusButton>
            </div>
          ) : (
            <div className="status-block">
              <p className="body-lg muted">Select an event to watch full screen.</p>
            </div>
          )}
        </div>
      </div>
      <div className="hint-bar">
        <span>
          <span className="key">Arrow keys</span>Navigate
        </span>
        <span>
          <span className="key">Enter</span>Watch
        </span>
        <span>
          <span className="key">Esc</span>Back
        </span>
      </div>
      {watching && selected && source && (
        <div className="sports-player-fullscreen">
          <iframe
            ref={frameRef}
            key={source.url}
            className="sports-frame"
            tabIndex={-1}
            src={source.url}
            title={`${selected.name} live stream`}
            allow="autoplay; fullscreen; picture-in-picture"
            allowFullScreen
            frameBorder="0"
          />
          <div className="sports-player-overlay">
            <div>
              <FocusButton
                focusId="sports-player-back"
                screen="sports"
                className="btn btn-pill"
                onClick={() => setWatching(false)}
                ariaLabel="Back to sports"
              >
                Back
              </FocusButton>
              <span className="sports-now-playing">{selected.name}</span>
            </div>
            <div>
              {sources.length > 1 && (
                <FocusButton
                  focusId="sports-player-source"
                  screen="sports"
                  className="btn source-btn"
                  onClick={() => {
                    const index = sources.findIndex((item) => item.url === source.url);
                    setSource(sources[(index + 1) % Math.max(1, sources.length)] ?? source);
                  }}
                  ariaLabel="Change source"
                >
                  Source
                </FocusButton>
              )}
              <FocusButton
                focusId="sports-player-fullscreen"
                screen="sports"
                className="btn source-btn"
                onClick={() => frameRef.current?.requestFullscreen?.()}
                ariaLabel="Fullscreen"
              >
                Fullscreen
              </FocusButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
