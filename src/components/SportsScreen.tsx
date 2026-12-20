import { useEffect, useMemo, useRef, useState } from "react";
import { FocusButton } from "./FocusButton";
import { useFocusable } from "../hooks/useFocusable";
import { useFocusRestore } from "../hooks/useFocusRestore";
import { nav } from "../lib/spatialNav";

type Source = { quality: string; url: string; live: boolean };
type Stream = {
  name: string; category: string; league?: string; stream_key: string;
  match_timestamp?: number; thumbnail_url?: string; iframe: string;
  additional_sources?: Source[]; viewers?: number;
};

const API = "https://streamfree.top/api/v1";
const categories = ["all", "soccer", "basketball", "hockey", "combat", "baseball", "football", "racing", "tennis", "cricket"];
const cache = new Map<string, { expires: number; streams: Stream[] }>();
const CACHE_MS = 60_000;

function StreamCard({ stream, selected, onSelect }: { stream: Stream; selected: boolean; onSelect: () => void }) {
  const { ref, focused } = useFocusable({ id: `sports-stream-${stream.stream_key}`, screen: "sports", group: "sports-streams" });
  return <button ref={ref as React.RefCallback<HTMLButtonElement>} className={`sports-event focusable${(selected || focused) ? " is-focused" : ""}`} onClick={onSelect} aria-label={`Watch ${stream.name}`}>
    <div><strong>{stream.name}</strong><span className="muted">{stream.league || stream.category}</span></div>
    <span className="live-dot">LIVE</span>
  </button>;
}

export function SportsScreen({ onBack }: { onBack: () => void }) {
  const [category, setCategory] = useState("all");
  const [streams, setStreams] = useState<Stream[]>([]);
  const [selected, setSelected] = useState<Stream | null>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [watching, setWatching] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const pointerInteracting = useRef(false);
  useFocusRestore("sports", "sports-category-all");

  useEffect(() => {
    let cancelled = false;
    const cached = cache.get(category);
    if (cached && cached.expires > Date.now()) {
      setStreams(cached.streams); setSelected((current) => current && cached.streams.some((item) => item.stream_key === current.stream_key) ? current : cached.streams[0] ?? null); setLoading(false); return;
    }
    setLoading(true); setError(null);
    fetch(`${API}/streams${category === "all" ? "" : `?category=${encodeURIComponent(category)}`}`)
      .then((response) => { if (!response.ok) throw new Error(`Request failed (${response.status})`); return response.json(); })
      .then((data) => {
        const next = Array.isArray(data.streams) ? data.streams as Stream[] : [];
        cache.set(category, { expires: Date.now() + CACHE_MS, streams: next });
        if (!cancelled) { setStreams(next); setSelected((current) => current && next.some((item) => item.stream_key === current.stream_key) ? current : next[0] ?? null); }
      })
      .catch((reason) => { if (!cancelled) setError(reason instanceof Error ? reason.message : "Unable to load live sports"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [category]);

  const sources = useMemo<Source[]>(() => selected ? [{ quality: "Main", url: selected.iframe, live: true }, ...(selected.additional_sources ?? [])].filter((item) => item.live) : [], [selected]);
  useEffect(() => setSource(sources[0] ?? null), [sources]);

  useEffect(() => {
    if (!watching) return;
    const focusPlayer = window.setTimeout(() => nav.focus("sports-player-back", { pushHistory: false }), 0);
    const keepFocusOutOfEmbed = () => {
      if (pointerInteracting.current) return;
      if (document.activeElement instanceof HTMLIFrameElement) nav.focus("sports-player-back", { pushHistory: false });
    };
    document.addEventListener("focusin", keepFocusOutOfEmbed, true);
    const timer = window.setInterval(keepFocusOutOfEmbed, 500);
    return () => { window.clearTimeout(focusPlayer); document.removeEventListener("focusin", keepFocusOutOfEmbed, true); window.clearInterval(timer); };
  }, [watching]);

  // Give the provider player time to initialize, then make a best-effort
  // activation at the iframe's center. Browsers keep the iframe document
  // cross-origin, so this can focus/click the frame element but cannot
  // synthesize a trusted click inside the provider's document.
  useEffect(() => {
    if (!watching || !source) return;
    const timer = window.setTimeout(() => {
      const frame = frameRef.current;
      if (!frame) return;
      const rect = frame.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      pointerInteracting.current = true;
      frame.focus();
      frame.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 0 }));
      frame.contentWindow?.focus();
      window.setTimeout(() => { pointerInteracting.current = false; }, 2500);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [watching, source]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter", " ", "Escape"].includes(event.key)) return;
      const current = nav.current();
      if (!current || !current.startsWith("sports-")) return;
      event.preventDefault(); event.stopPropagation();
      if (watching && current.startsWith("sports-player-")) {
        const controls = ["sports-player-back", "sports-player-source", "sports-player-fullscreen"];
        const index = controls.indexOf(current);
        if (event.key === "Escape") { setWatching(false); return; }
        if (event.key === "Enter" || event.key === " ") { nav.currentElement()?.click(); return; }
        if (event.key === "ArrowLeft") nav.focus(controls[Math.max(0, index - 1)]!, { pushHistory: false });
        if (event.key === "ArrowRight") nav.focus(controls[Math.min(controls.length - 1, index + 1)]!, { pushHistory: false });
        return;
      }
      const ids = categories.map((item) => `sports-category-${item}`);
      const streamIds = streams.map((item) => `sports-stream-${item.stream_key}`);
      const categoryIndex = ids.indexOf(current);
      const streamIndex = streamIds.indexOf(current);
      if (event.key === "Escape") { onBack(); return; }
      if (event.key === "Enter" || event.key === " ") { nav.currentElement()?.click(); return; }
      if (categoryIndex >= 0) {
        if (event.key === "ArrowLeft") nav.focus(ids[Math.max(0, categoryIndex - 1)]!, { pushHistory: false });
        if (event.key === "ArrowRight") nav.focus(ids[Math.min(ids.length - 1, categoryIndex + 1)]!, { pushHistory: false });
        if (event.key === "ArrowDown" && streamIds.length) nav.focus(streamIds[0]!, { pushHistory: false });
      } else if (streamIndex >= 0) {
        if (event.key === "ArrowUp") nav.focus(streamIndex === 0 ? ids[ids.indexOf(`sports-category-${category}`)]! : streamIds[streamIndex - 1]!, { pushHistory: false });
        if (event.key === "ArrowDown") nav.focus(streamIds[Math.min(streamIds.length - 1, streamIndex + 1)]!, { pushHistory: false });
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [category, streams, watching, onBack]);

  return <div className="screen sports-screen" aria-label="Live sports">
    <div className="top-bar"><FocusButton focusId="sports-back" screen="sports" className="btn btn-pill" onClick={onBack} ariaLabel="Back">Back</FocusButton><div><div className="display-lg">Live <span className="brand-accent">Sports</span></div><div className="muted">Currently live</div></div></div>
    <div className="sports-categories">{categories.map((item) => <FocusButton key={item} focusId={`sports-category-${item}`} screen="sports" group="sports-categories" className={`btn btn-pill${category === item ? " is-active" : ""}`} onClick={() => setCategory(item)} ariaLabel={`Filter ${item}`}>{item[0].toUpperCase() + item.slice(1)}</FocusButton>)}</div>
    <div className="sports-layout"><div className="sports-list glass">
      {loading && <div className="status-block"><p className="muted">Checking live events…</p></div>}
      {!loading && error && <div className="status-block"><p className="body-lg">{error}</p><button className="btn" onClick={() => window.location.reload()}>Retry</button></div>}
      {!loading && !error && streams.length === 0 && <div className="status-block"><p className="body-lg muted">No live events in this category.</p></div>}
      {streams.map((stream) => <StreamCard key={stream.stream_key} stream={stream} selected={selected?.stream_key === stream.stream_key} onSelect={() => { setSelected(stream); setSource({ quality: "Main", url: stream.iframe, live: true }); setWatching(true); }} />)}
    </div><div className="sports-player-preview glass"><div className="status-block"><p className="body-lg muted">Select an event to watch full screen.</p></div></div></div>
    <div className="hint-bar"><span><span className="key">Arrow keys</span>Navigate</span><span><span className="key">Enter</span>Watch</span><span><span className="key">Esc</span>Back</span></div>
    {watching && selected && source && <div className="sports-player-fullscreen"><iframe ref={frameRef} key={source.url} className="sports-frame" tabIndex={-1} src={source.url} title={`${selected.name} live stream`} allow="autoplay; fullscreen; picture-in-picture" allowFullScreen frameBorder="0" onPointerDown={() => { pointerInteracting.current = true; window.setTimeout(() => { pointerInteracting.current = false; }, 2500); }} />
      <div className="sports-player-overlay"><div><FocusButton focusId="sports-player-back" screen="sports" className="btn btn-pill" onClick={() => setWatching(false)} ariaLabel="Back to sports">Back</FocusButton><span className="sports-now-playing">{selected.name}</span></div><div><FocusButton focusId="sports-player-source" screen="sports" className="btn source-btn" onClick={() => { const index = sources.findIndex((item) => item.url === source.url); setSource(sources[(index + 1) % Math.max(1, sources.length)] ?? source); }} ariaLabel="Change source">Source</FocusButton><FocusButton focusId="sports-player-fullscreen" screen="sports" className="btn source-btn" onClick={() => frameRef.current?.requestFullscreen?.()} ariaLabel="Fullscreen">Fullscreen</FocusButton></div></div>
    </div>}
  </div>;
}
