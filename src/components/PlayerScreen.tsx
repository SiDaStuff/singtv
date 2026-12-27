/**
 * Player screen: service embed, always-fullscreen, D-pad
 * overlay.
 *
 * Route args: kind = "movie" | "tv", id = item id (omdb:tt…).
 * For tv: a season→episode picker (spatial nav) precedes playback; the
 * season list comes from the item's totalSeasons (OMDb) and each season's
 * episode list (with titles) is fetched from OMDb's season endpoint and
 * cached in memory. Back from the picker returns to Details. During playback
 * Back shows the overlay, then exits. Progress is keyed per-episode and
 * throttled (trailing write + flush on pause/seek/exit/ended/unmount).
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useFocusable } from "../hooks/useFocusable";
import { useFocusRestore } from "../hooks/useFocusRestore";
import { usePlaybackFocus } from "../hooks/usePlaybackFocus";
import { FocusButton } from "./FocusButton";
import { nav, type FocusNeighbors } from "../lib/spatialNav";
import { getSeasonEpisodes, type EpisodeInfo } from "../lib/omdb";
import {
  applyPlayerEvent,
  advanceSeekStreak,
  clampSeek,
  formatTime,
  isPlayerEventName,
  nextEpisode,
  seekStepForStreak,
  SEEK_STREAK_RESET,
  type SeekStreak,
  type PlayerState,
} from "../lib/embed";
import {
  loadServiceConfig,
  getActiveService,
  setActiveService,
  buildServiceEmbedUrl,
  sendPlayerCommand,
  parseServicePlayerMessage,
  vidUpEventId,
  type PlayerCommand,
  type PlayService,
} from "../lib/services";
import {
  loadProgress,
  getProgress,
  vidUpProgress,
  upsertProgressWithMeta,
  progressKey,
  type ProgressRecord,
} from "../lib/progress";
import { loadPrefs } from "../lib/prefs";
import { isActivateKey, isBackKey, isTextField } from "../lib/keys";
import { frameConnectionError, type ConnectionError } from "../lib/connectionErrors";
import type { TitleDetails } from "../lib/models";

const OVERLAY_TIMEOUT_MS = 3500;
const LOAD_TIMEOUT_MS = 15000;
const WRITE_THROTTLE_MS = 8000;
const COMMAND_TIMEOUT_MS = 10000;

export interface PlayTarget {
  item: TitleDetails & { tmdbId?: number | null };
  kind: "movie" | "tv";
  season?: number;
  episode?: number;
}

interface PlayerScreenProps {
  target: PlayTarget;
  onExit: () => void;
}

type Phase = "picker" | "loading" | "playing" | "error";

/** Season count: OMDb totalSeasons drives it; fall back to 1 when absent. */
export function seasonCount(totalSeasons: number | null | undefined): number {
  const n = Number(totalSeasons);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

/** Picker label for an episode; falls back to "Episode N" without a title. */
export function episodeLabel(ep: EpisodeInfo): string {
  return ep.title || `Episode ${ep.episode}`;
}

// ------------------------------------------------------------------ picker

interface PickerProps {
  item: TitleDetails;
  totalSeasons: number;
  imdbId: string;
  onSelect: (season: number, episode: number) => void;
}

function EpisodePicker({ item, totalSeasons, imdbId, onSelect }: PickerProps) {
  useFocusRestore("picker", "picker-s1-e1");
  const seasons = useMemo(() => Array.from({ length: totalSeasons }, (_, i) => i + 1), [totalSeasons]);

  return (
    <div className="screen" aria-label="Episode picker">
      <div className="top-bar">
        <div className="brand-mark">
          <span className="display-lg">
            {item.title} <span className="brand-accent">episodes</span>
          </span>
        </div>
      </div>
      <div className="picker-scroll">
        {seasons.map((s) => (
          <SeasonRow key={s} season={s} imdbId={imdbId} onSelect={onSelect} />
        ))}
      </div>
      <div className="hint-bar">
        <span>
          <span className="key">Enter</span>Play episode
        </span>
        <span>
          <span className="key">Esc</span>Back to details
        </span>
      </div>
    </div>
  );
}

function SeasonRow({
  season,
  imdbId,
  onSelect,
}: {
  season: number;
  imdbId: string;
  onSelect: (s: number, e: number) => void;
}) {
  const [episodes, setEpisodes] = useState<EpisodeInfo[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getSeasonEpisodes(imdbId, season)
      .then((eps) => {
        if (!cancelled) setEpisodes(eps);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [imdbId, season]);

  // First season: once its pills are registered, focus the first episode so
  // Enter immediately plays it (useFocusRestore ran before data arrived).
  useEffect(() => {
    if (season !== 1 || !episodes || episodes.length === 0) return;
    if (!nav.current()) {
      nav.focus(`picker-s1-e${episodes[0]!.episode}`, { pushHistory: false });
    }
  }, [season, episodes]);

  // Unknown season (OMDb has no data) — render numeric pills so the user can
  // still attempt playback; error state surfaces below otherwise.
  const list: EpisodeInfo[] =
    episodes ??
    (failed
      ? []
      : // while loading show nothing (row collapses; loads fast + cached)
        []);

  if (failed) {
    return (
      <section className="row-section" aria-label={`Season ${season} unavailable`}>
        <div className="row-header">
          <h2 className="title-md">Season {season}</h2>
          <span className="muted">Episode list unavailable</span>
        </div>
      </section>
    );
  }

  return (
    <section className="row-section">
      <div className="row-header">
        <h2 className="title-md">Season {season}</h2>
      </div>
      <div className="row-scroller">
        {list.map((ep) => (
          <EpisodePill key={`${season}-${ep.episode}`} season={season} episode={ep} onSelect={onSelect} />
        ))}
      </div>
    </section>
  );
}

function EpisodePill({
  season,
  episode,
  onSelect,
}: {
  season: number;
  episode: EpisodeInfo;
  onSelect: (s: number, e: number) => void;
}) {
  const focusId = `picker-s${season}-e${episode.episode}`;
  const { ref, focused } = useFocusable({ id: focusId, screen: "picker", group: `picker-s${season}` });
  return (
    <button
      ref={ref as React.RefCallback<HTMLButtonElement>}
      className={`ep-pill focusable${focused ? " is-focused" : ""}`}
      onClick={() => onSelect(season, episode.episode)}
      aria-label={`Season ${season} episode ${episode.episode}: ${episodeLabel(episode)}`}
    >
      <span className="ep-num">E{String(episode.episode).padStart(2, "0")}</span>
      <span className="ep-title">{episodeLabel(episode)}</span>
    </button>
  );
}

// ------------------------------------------------------------------ overlay

interface OverlayProps {
  state: PlayerState;
  visible: boolean;
  onTogglePlay: () => void;
  onBack: () => void;
  onToggleMute: () => void;
  onNextEpisode?: () => void;
  canNext: boolean;
  onPlayerControls?: () => void;
  nativeOnly?: boolean;
  controlNotice?: string | null;
}

function Overlay({ state, visible, onTogglePlay, onBack, onToggleMute, onNextEpisode, canNext, onPlayerControls, nativeOnly, controlNotice }: OverlayProps) {
  const progress = state.duration > 0 ? state.currentTime / state.duration : 0;
  const remaining = Math.max(0, state.duration - state.currentTime);
  if (nativeOnly && onPlayerControls) {
    return (
      <div className={`player-overlay${visible ? " visible" : ""}`} aria-hidden={!visible}>
        <div className="overlay-top">
          <OverlayButton focusId="player-back" label="Back" onClick={onBack}
            neighbors={{ down: "player-native-controls", up: null, left: null, right: null }} />
        </div>
        <div className="overlay-bottom">
          <OverlayButton focusId="player-native-controls" label="Player controls" onClick={onPlayerControls}
            neighbors={{ up: "player-back", down: null, left: null, right: canNext ? "player-next" : null }} />
          <div className="scrubber-wrap">
            {state.duration > 0 && <>
              <div className="scrubber-track">
                <div className="scrubber-fill" style={{ width: `${Math.min(100, progress * 100)}%` }} />
              </div>
              <div className="scrubber-times">
                <span>{formatTime(state.currentTime)}</span>
                <span>{state.playing ? "Playing" : "Paused"}{state.muted || state.volume === 0 ? " · Muted" : ""}</span>
                <span>-{formatTime(remaining)}</span>
              </div>
            </>}
          </div>
          {canNext && onNextEpisode && <OverlayButton focusId="player-next" label="Next Episode" onClick={onNextEpisode}
            neighbors={{ up: "player-back", down: null, left: "player-native-controls", right: null }} />}
        </div>
      </div>
    );
  }
  return (
    <div className={`player-overlay${visible ? " visible" : ""}`} aria-hidden={!visible}>
      <div className="overlay-top">
        <OverlayButton focusId="player-back" label="Back" onClick={onBack} group="player"
          neighbors={{ down: "player-playpause", up: null, left: null, right: onPlayerControls ? "player-native-controls" : null }} />
        {onPlayerControls && <OverlayButton focusId="player-native-controls" label="Player controls"
          onClick={onPlayerControls} group="player"
          neighbors={{ down: "player-mute", up: null, left: "player-back", right: null }} />}
      </div>
      {controlNotice && <p className="player-control-notice" role="status">{controlNotice}</p>}
      <div className="overlay-bottom">
        <OverlayButton
          focusId="player-playpause"
          label={state.playing ? "Pause" : "Play"}
          onClick={onTogglePlay}
          group="player"
          neighbors={{ up: "player-back", down: null, left: null, right: "player-scrubber" }}
        />
        <div className="scrubber-wrap">
          <Scrubber focused={visible} progress={progress} nextControl={canNext ? "player-next" : "player-mute"} />
          <div className="scrubber-times">
            <span>{formatTime(state.currentTime)}</span>
            <span>-{formatTime(remaining)}</span>
          </div>
        </div>
        {canNext && onNextEpisode && (
          <OverlayButton focusId="player-next" label="Next Episode" onClick={onNextEpisode} group="player"
            neighbors={{ up: "player-back", down: null, left: "player-scrubber", right: "player-mute" }} />
        )}
        <OverlayButton
          focusId="player-mute"
          label={state.muted || state.volume === 0 ? "Unmute" : "Mute"}
          onClick={onToggleMute}
          group="player"
          neighbors={{ up: "player-back", down: null, left: canNext ? "player-next" : "player-scrubber", right: null }}
        />
      </div>
    </div>
  );
}

function OverlayButton({
  focusId,
  label,
  onClick,
  group,
  neighbors,
}: {
  focusId: string;
  label: string;
  onClick: () => void;
  group?: string;
  neighbors?: FocusNeighbors;
}) {
  const { ref, focused } = useFocusable({ id: focusId, screen: "player", group, neighbors });
  return (
    <button
      ref={ref as React.RefCallback<HTMLButtonElement>}
      className={`btn overlay-btn focusable${focused ? " is-focused" : ""}`}
      onClick={() => onClick()}
    >
      {label}
    </button>
  );
}

function Scrubber({
  focused,
  progress,
  nextControl,
}: {
  focused: boolean;
  progress: number;
  nextControl: string;
}) {
  const { ref, focused: isFocused } = useFocusable({
    id: "player-scrubber",
    screen: "player",
    group: "player",
    neighbors: { up: "player-back", down: nextControl, left: "player-playpause", right: nextControl },
  });
  const active = focused && isFocused;
  return (
    <button
      ref={ref as React.RefCallback<HTMLButtonElement>}
      className={`scrubber focusable${active ? " is-focused" : ""}`}
      aria-label="Seek bar. Left and right seek; Down moves to the next control. Hold to accelerate seeking."
      onClick={() => {
        /* select on the scrubber toggles play/pause via host */
        window.dispatchEvent(new CustomEvent("singtv:scrubber-select"));
      }}
    >
      <div className="scrubber-track">
        <div className="scrubber-fill" style={{ width: `${Math.min(100, progress * 100)}%` }} />
      </div>
      {active && <div className="scrubber-hint">Left/right to seek · Down for more controls</div>}
      {/* seek targets come through the host key handler */}
      <span data-onseek="seek" style={{ display: "none" }} />
    </button>
  );
}

// ------------------------------------------------------------------ screen

export function PlayerScreen({ target, onExit }: PlayerScreenProps) {
  const { item, kind } = target;
  const [prefs] = useState(() => loadPrefs());
  const [phase, setPhase] = useState<Phase>(item.type === "series" && !target.episode ? "picker" : "loading");
  const [season, setSeason] = useState<number | undefined>(target.season);
  const [episode, setEpisode] = useState<number | undefined>(target.episode);
  const [playerState, setPlayerState] = useState<PlayerState>({ playing: false, currentTime: 0, duration: 0 });
  const [overlayVisible, setOverlayVisible] = useState(true);
  const [retryNonce, setRetryNonce] = useState(0);
  const [connectionError, setConnectionError] = useState<ConnectionError | null>(null);
  const [controlNotice, setControlNotice] = useState<string | null>(null);
  const [controlsBlocked, setControlsBlocked] = useState(false);
  const [embedControls, setEmbedControls] = useState(false);
  const accessDeniedRef = useRef(false);
  const manualFallbackRef = useRef(false);
  const mediaReadyRef = useRef(false);
  const bridgeReadyRef = useRef(false);
  const waitingForInteractionRef = useRef(false);
  const instanceId = useId().replace(/[^A-Za-z0-9_-]/g, "");
  const pendingCommands = useRef(new Map<PlayerCommand, { id: string; timer: number; value?: number | boolean }>());
  const seekIntentRef = useRef<number | null>(null);
  const activatePlayerControls = useCallback((reason?: string) => {
    // Leave the provider's native controls available after an API failure.
    // Do not replay the rejected action or pretend it changed the media.
    for (const request of pendingCommands.current.values()) window.clearTimeout(request.timer);
    pendingCommands.current.clear();
    seekIntentRef.current = null;
    if (reason) setControlNotice(reason);
    setEmbedControls(true);
  }, []);
  // Resume position for the current episode (per-episode progress key).
  const [resumeSeconds, setResumeSeconds] = useState<number>(() => {
    const key = progressKey(item.id, target.season, target.episode);
    const rec: ProgressRecord | undefined = loadProgress().find((r) => r.id === key);
    return rec && !rec.completed && rec.watched > 30 ? rec.watched : 0;
  });

  const [service, setService] = useState<PlayService>(() => getActiveService(loadServiceConfig()));
  const defaultControl = service.type === "vidup" ? "player-native-controls" : "player-playpause";

  // Scope spatial nav to the player screen and focus the primary control.
  useEffect(() => {
    if (phase === "picker") return;
    nav.scopeScreen("player");
    if (phase === "error") {
      setEmbedControls(false);
      nav.focus("player-retry", { pushHistory: false });
      return;
    }
    if (!nav.current()) {
      nav.focus(defaultControl, { pushHistory: false });
    }
  }, [phase, retryNonce, defaultControl]);

  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const overlayTimer = useRef<number | null>(null);
  const showOverlayRef = useRef<(() => void) | null>(null);
  const playerStateRef = useRef(playerState);
  playerStateRef.current = playerState;
  const audibleVolumeRef = useRef(1);
  if (playerState.volume != null && playerState.volume > 0) audibleVolumeRef.current = playerState.volume;

  const tmdbId = item.tmdbId ?? null;
  const progressId = progressKey(item.id, season, episode);
  const vidUp = useRef({ tmdbId, ended: false, updated: 0 });

  const embedUrl = useMemo(() => {
    if (phase === "picker" || !service) return null;
    try {
      const url = new URL(buildServiceEmbedUrl(
        service,
        { kind: kind === "tv" ? "series" : "movie", tmdbId: tmdbId ?? undefined, imdbId: item.imdbId, season, episode },
        {
          autoplay: true,
          color: "0a84ff",
          t: resumeSeconds || undefined,
          sub: prefs.subtitle || undefined,
          // VidUp has no episodechange event. Advance from ended here so the
          // URL, resume position and episode key always move together.
          autonext: kind === "tv" ? service.type !== "vidup" && prefs.autoplayNext : undefined,
          nextButton: service.type !== "vidup",
        }
      ));
      if (service.type === "vidfast") url.searchParams.set("playerId", `singtv-${instanceId}-${retryNonce}`);
      return url.href;
    } catch {
      return null;
    }
  }, [phase, service, kind, tmdbId, item.imdbId, season, episode, resumeSeconds, prefs.subtitle, prefs.autoplayNext, instanceId, retryNonce]);
  const restorePlaybackFocus = usePlaybackFocus(!embedControls && phase !== "picker" && !!embedUrl, "player",
    ".player-screen button", phase === "error" ? "player-retry" : defaultControl);

  // Reset requests and permissions with each iframe, and discard old replies.
  useEffect(() => {
    setControlNotice(null);
    const saved = service.type === "vidup" ? getProgress(progressId) : undefined;
    vidUp.current = { tmdbId: tmdbId ?? saved?.tmdbId ?? null, ended: false, updated: saved?.last_updated ?? 0 };
    setControlsBlocked(false);
    accessDeniedRef.current = false;
    manualFallbackRef.current = false;
    mediaReadyRef.current = false;
    bridgeReadyRef.current = false;
    waitingForInteractionRef.current = false;
    setEmbedControls(false);
    seekIntentRef.current = null;
    const pending = pendingCommands.current;
    return () => {
      for (const request of pending.values()) window.clearTimeout(request.timer);
      pending.clear();
    };
  }, [embedUrl, retryNonce, tmdbId, progressId, service.type]);

  useEffect(() => {
    if (embedControls) frameRef.current?.focus();
  }, [embedControls]);

  // The native shell can report TLS/network failures inside a cross-origin
  // iframe. Ignore failed ads, images and stale requests from a prior player.
  useEffect(() => {
    setConnectionError(null);
    if (!embedUrl) return;
    function onResourceError(event: Event) {
      const error = frameConnectionError((event as CustomEvent<unknown>).detail, embedUrl!);
      if (!error) return;
      setConnectionError(error);
      setPhase("error");
    }
    window.addEventListener("singtv:resourceerror", onResourceError);
    return () => window.removeEventListener("singtv:resourceerror", onResourceError);
  }, [embedUrl, retryNonce]);

  // ---- progress tracker (PLAYER_EVENT fallback + MEDIA_DATA), per-episode keyed
  const progressInfoRef = useRef({ id: progressId, season, episode });
  progressInfoRef.current = { id: progressId, season, episode };
  const pendingRef = useRef<{ time: number; duration: number } | null>(null);
  const lastWriteRef = useRef(0);
  const throttleTimerRef = useRef<number | null>(null);

  const clearThrottleTimer = useCallback(() => {
    if (throttleTimerRef.current !== null) {
      window.clearTimeout(throttleTimerRef.current);
      throttleTimerRef.current = null;
    }
  }, []);

  const writeProgress = useCallback(
    (currentTime: number, duration: number, ended = false) => {
      if (!Number.isFinite(currentTime)) return;
      if (!ended && currentTime <= 1) return;
      const info = progressInfoRef.current;
      const watched = ended ? (duration > 0 ? duration : currentTime) : currentTime;
      upsertProgressWithMeta({
        id: info.id,
        type: item.type,
        title: item.title,
        watched,
        duration: duration > 0 ? duration : null,
        last_updated: Date.now(),
        season: info.season,
        episode: info.episode,
        posterUrl: item.posterUrl ?? null,
        year: item.year ?? null,
        tmdbId: item.tmdbId ?? vidUp.current.tmdbId,
        completed: ended ? true : undefined,
      });
      lastWriteRef.current = Date.now();
      pendingRef.current = null;
    },
    [item.type, item.title, item.posterUrl, item.year, item.tmdbId]
  );

  // Throttled writes: immediate if the last write was long enough ago,
  // otherwise remember the latest sample and flush it on a trailing timer.
  const trackProgress = useCallback(
    (time: number, duration: number, ended = false) => {
      if (ended) {
        clearThrottleTimer();
        writeProgress(time, duration, true);
        return;
      }
      if (!Number.isFinite(time) || time <= 1) return;
      pendingRef.current = { time, duration };
      const elapsed = Date.now() - lastWriteRef.current;
      if (elapsed >= WRITE_THROTTLE_MS) {
        clearThrottleTimer();
        writeProgress(time, duration, false);
      } else if (throttleTimerRef.current === null) {
        throttleTimerRef.current = window.setTimeout(() => {
          throttleTimerRef.current = null;
          const pending = pendingRef.current;
          if (pending) writeProgress(pending.time, pending.duration, false);
        }, WRITE_THROTTLE_MS - elapsed);
      }
    },
    [clearThrottleTimer, writeProgress]
  );

  const flushPending = useCallback(() => {
    clearThrottleTimer();
    const pending = pendingRef.current;
    if (pending) writeProgress(pending.time, pending.duration, false);
  }, [clearThrottleTimer, writeProgress]);

  const flushRef = useRef(flushPending);
  flushRef.current = flushPending;
  // Flush any trailing sample when the player unmounts.
  useEffect(() => {
    return () => {
      clearThrottleTimer();
      const pending = pendingRef.current;
      if (pending) writeProgress(pending.time, pending.duration, false);
    };
  }, [clearThrottleTimer, writeProgress]);

  // Jump to another episode locally (Next Episode button / embed episodechange).
  const lastAdvanceRef = useRef(0);
  const goToEpisode = useCallback(
    (s: number, e: number) => {
      flushPending();
      clearThrottleTimer();
      pendingRef.current = null;
      const key = progressKey(item.id, s, e);
      const rec = loadProgress().find((r) => r.id === key);
      setResumeSeconds(rec && !rec.completed && rec.watched > 30 ? rec.watched : 0);
      progressInfoRef.current = { id: key, season: s, episode: e };
      setSeason(s);
      setEpisode(e);
      setPlayerState((st) => ({ playing: false, currentTime: 0, duration: 0, muted: st.muted }));
      lastAdvanceRef.current = Date.now();
      setRetryNonce((n) => n + 1);
      setPhase("loading");
      showOverlayRef.current?.();
    },
    [flushPending, clearThrottleTimer, item.id]
  );

  const goToNextEpisode = useCallback(async () => {
    if (kind !== "tv" || season == null || episode == null) return;
    const frame = frameRef.current;
    let lastEp: number | undefined;
    if (item.imdbId) {
      try {
        const eps = await getSeasonEpisodes(item.imdbId, season);
        if (eps.length > 0) lastEp = Math.max(...eps.map((x) => x.episode));
      } catch {
        /* fall back to incrementing within the season */
      }
    }
    if (frameRef.current !== frame) return;
    const total = seasonCount(item.totalSeasons);
    if (lastEp != null && episode >= lastEp && season >= total) return;
    const next = nextEpisode(season, episode, lastEp);
    goToEpisode(next.season, next.episode);
  }, [kind, season, episode, item.imdbId, item.totalSeasons, goToEpisode]);

  // ---- window message listener (filtered by the active service's origin)
  useEffect(() => {
    if (!service) return;
    const svc = service;
    function onMessage(event: MessageEvent): void {
      const parsed = parseServicePlayerMessage(svc, event, frameRef.current);
      if (!parsed) return;
      if (parsed.type === "PLAYER_EVENT") {
        const data = parsed.data as {
          event?: string;
          currentTime?: number;
          duration?: number;
          playing?: boolean;
          muted?: boolean;
          volume?: number;
          buffering?: boolean;
          command?: PlayerCommand;
          requestId?: string;
          ok?: boolean;
          code?: string;
          message?: string;
          controlState?: string;
          ready?: boolean;
          fatal?: boolean;
          stage?: string;
        };
        if (!data || typeof data.event !== "string") return;
        if (svc.type === "vidup") {
          const id = vidUpEventId(parsed.data, target.kind, season, episode);
          const current = vidUp.current;
          if (!id || (current.tmdbId != null && current.tmdbId !== id)) return;
          // An IMDb embed resolves to a TMDB id in the first player event.
          current.tmdbId = id;
          if (current.ended && data.event !== "play") return;
          current.ended = data.event === "ended";
          if ((data.currentTime ?? 0) > 1) current.updated = Date.now();
        }
        if (svc.type === "vidfast") {
          if (data.event === "ready" && data.stage === "bridge" && !bridgeReadyRef.current) {
            bridgeReadyRef.current = true;
            sendPlayerCommand(svc, frameRef.current, "getStatus");
          }
          if (data.event === "commandresult") {
            const pending = data.command && pendingCommands.current.get(data.command);
            if (!pending || pending.id !== data.requestId) return;
            window.clearTimeout(pending.timer);
            pendingCommands.current.delete(data.command!);
            if (data.command === "seek") seekIntentRef.current = null;
            if (data.ok === false) {
              const denied = ["unauthorized", "controls_disabled", "suspended", "authorization_unavailable"].includes(data.code ?? "");
              const interaction = ["interaction_required", "ad_pending"].includes(data.code ?? "");
              const notReady = ["not_ready", "queue_overflow"].includes(data.code ?? "");
              if (denied) accessDeniedRef.current = true;
              if (notReady) mediaReadyRef.current = false;
              if (interaction) waitingForInteractionRef.current = true;
              if (denied || interaction) {
                setControlsBlocked(true);
                for (const request of pendingCommands.current.values()) window.clearTimeout(request.timer);
                pendingCommands.current.clear();
                seekIntentRef.current = null;
              }
              setControlNotice(denied
                ? `VidFast rejected app controls (${data.code}). ${data.message || "Using its built-in TV controls."}`
                : interaction ? "Follow the prompt inside VidFast using the remote."
                : `VidFast could not ${data.command}: ${data.message || data.code || "request failed"}.`);
              if (!notReady) {
                manualFallbackRef.current = !interaction;
                activatePlayerControls();
              } else {
                showOverlayRef.current?.();
              }
            } else if (data.ok === true) {
              // Acknowledged fields only; unsuccessful commands never move
              // the scrubber or flip the Play/Mute labels.
              const next = applyPlayerEvent(playerStateRef.current, {
                event: "playerstatus", currentTime: data.currentTime ?? playerStateRef.current.currentTime,
                duration: data.duration ?? playerStateRef.current.duration,
                playing: data.playing, muted: data.muted, volume: data.volume,
              });
              playerStateRef.current = next;
              setPlayerState(next);
              setControlNotice(null);
            }
            return;
          }
          if (data.event === "error") {
            if (data.fatal === true) {
              mediaReadyRef.current = false;
              for (const request of pendingCommands.current.values()) window.clearTimeout(request.timer);
              pendingCommands.current.clear();
              setEmbedControls(false);
              setPhase("error");
            } else {
              setControlNotice(data.message || "VidFast reported a playback problem. Try Player controls.");
              showOverlayRef.current?.();
            }
            return;
          }
          if (typeof data.ready === "boolean" || typeof data.controlState === "string") {
            if (typeof data.ready === "boolean") mediaReadyRef.current = data.ready;
            if (["interaction_required", "ad_pending"].includes(data.controlState ?? "")) {
              const needsHandoff = !waitingForInteractionRef.current;
              waitingForInteractionRef.current = true;
              mediaReadyRef.current = false;
              setControlsBlocked(true);
              for (const request of pendingCommands.current.values()) window.clearTimeout(request.timer);
              pendingCommands.current.clear();
              seekIntentRef.current = null;
              setControlNotice("Follow the prompt inside VidFast using the remote.");
              if (needsHandoff) activatePlayerControls();
            } else if (!accessDeniedRef.current && data.ready === true && ["playing", "paused"].includes(data.controlState ?? "")) {
              const wasWaiting = waitingForInteractionRef.current;
              waitingForInteractionRef.current = false;
              setControlsBlocked(false);
              setControlNotice(null);
              if (wasWaiting && data.event === "controlstatechange") {
                // Resume from a fresh snapshot, never replay a denied action.
                sendPlayerCommand(svc, frameRef.current, "getStatus");
              }
            } else if (data.ready === false || data.controlState === "ready") {
              mediaReadyRef.current = false;
            }
          }
        }
        if (!isPlayerEventName(data.event)) return;
        const prevState = playerStateRef.current;
        const next = applyPlayerEvent(prevState, {
          event: data.event,
          currentTime: data.currentTime ?? prevState.currentTime,
          duration: data.duration ?? prevState.duration,
          playing: data.playing,
          muted: data.muted,
          volume: data.volume,
          buffering: data.buffering,
        });
        playerStateRef.current = next;
        setPlayerState(next);
        if (svc.type === "vidfast") {
          // A real media event/snapshot can confirm an action even if the
          // commandresult packet is missing. Never time out working controls.
          for (const [cmd, request] of pendingCommands.current) {
            const confirmed =
              (cmd === "play" && (data.event === "play" || data.playing === true)) ||
              (cmd === "pause" && (data.event === "pause" || data.playing === false)) ||
              (cmd === "mute" && typeof data.muted === "boolean" && data.muted === request.value) ||
              (cmd === "volume" && typeof data.volume === "number" && typeof request.value === "number" && Math.abs(data.volume - request.value) < 0.01) ||
              (cmd === "seek" && data.event === "seeked" && typeof data.currentTime === "number" && typeof request.value === "number" && Math.abs(data.currentTime - request.value) < 1);
            if (confirmed) {
              window.clearTimeout(request.timer);
              pendingCommands.current.delete(cmd);
              if (cmd === "seek") seekIntentRef.current = null;
            }
          }
        }
        if (data.event === "seeked" && !pendingCommands.current.has("seek")) seekIntentRef.current = null;
        if (data.event === "timeupdate" || (svc.type === "vidup" && data.event === "play")) {
          trackProgress(next.currentTime, next.duration);
        } else if (data.event === "ended") {
          trackProgress(next.currentTime, next.duration, true);
          if (svc.type === "vidup" && target.kind === "tv" && prefs.autoplayNext) void goToNextEpisode();
          if (target.kind === "tv" && !prefs.autoplayNext) {
            showOverlayRef.current?.();
          }
        } else if (data.event === "pause" || data.event === "seeked") {
          if (svc.type === "vidup") trackProgress(next.currentTime, next.duration);
          flushPending();
        } else if (data.event === "playerstatus") {
          trackProgress(next.currentTime, next.duration);
        } else if (data.event === "episodechange") {
          // The embed advanced on its own: close out the previous episode and
          // point progress tracking at the next one.
          if (Date.now() - lastAdvanceRef.current > 3000) {
            const prev = progressInfoRef.current;
            if (prev.season != null && prev.episode != null) {
              const pts = next.duration > 0 ? next.duration : prevState.currentTime;
              if (pts > 1) writeProgress(pts, next.duration > 0 ? next.duration : pts, true);
            }
            const s = prev.season ?? season;
            const e = prev.episode ?? episode;
            if (s != null && e != null) {
              const n = nextEpisode(s, e);
              goToEpisode(n.season, n.episode);
            }
          }
        }
        if (svc.type === "vidup" || data.event === "play" || data.event === "pause" || data.event === "seeked" || data.event === "playerstatus" || data.event === "ready") {
          // frame is alive and responding — switch from loading to playing
          setPhase((p) => (p === "loading" ? "playing" : p));
        }
      } else if (parsed.type === "MEDIA_DATA") {
        if (svc.type === "vidup") {
          const current = vidUp.current;
          if (!current.tmdbId || current.ended) return;
          const sample = vidUpProgress(parsed.data, current.tmdbId, target.kind, season, episode);
          if (!sample) return;
          if (sample.updated != null && sample.updated <= current.updated) return;
          current.updated = sample.updated ?? Date.now();
          trackProgress(sample.watched, sample.duration);
          return;
        }
        // documented progress payload; persist directly (throttled)
        if (parsed.data && typeof parsed.data === "object") {
          const d = parsed.data as Record<string, unknown>;
          const watched = Number(d.progress ?? d.currentTime ?? d.watched);
          const dur = Number(d.duration ?? d.runtime);
          if (Number.isFinite(watched) && watched > 0) {
            trackProgress(watched, Number.isFinite(dur) && dur > 0 ? dur : 0);
          }
        }
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [service, target.kind, prefs.autoplayNext, season, episode, trackProgress, flushPending, writeProgress, goToEpisode, goToNextEpisode, activatePlayerControls]);

  // Register the message listener above before starting navigation. A src
  // attribute in render can race the bridge's first ready event.
  useEffect(() => {
    const frame = frameRef.current;
    if (frame && embedUrl && frame.getAttribute("src") !== embedUrl) frame.src = embedUrl;
  }, [embedUrl, retryNonce]);

  // No embeddable id: focus the Back button of the unavailable state.
  useEffect(() => {
    if (phase !== "picker" && !embedUrl && phase !== "error") {
      nav.focus("player-unavailable-back", { pushHistory: false });
    }
  }, [phase, embedUrl]);

  // Load timeout: if nothing responds within LOAD_TIMEOUT_MS, surface Retry.
  useEffect(() => {
    if (phase !== "loading" || !embedUrl) return;
    const id = window.setTimeout(() => {
      setPhase((p) => (p === "loading" ? "error" : p));
    }, LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(id);
  }, [phase, embedUrl, retryNonce]);

  // VidFast pushes playback snapshots. Do not poll or automatically retry
  // rejected commands; doing so can rate-limit or suspend external controls.

  // ---- overlay visibility
  const showOverlay = useCallback(() => {
    setOverlayVisible(true);
    if (overlayTimer.current !== null) window.clearTimeout(overlayTimer.current);
    if (!controlNotice) overlayTimer.current = window.setTimeout(() => setOverlayVisible(false), OVERLAY_TIMEOUT_MS);
  }, [controlNotice]);
  showOverlayRef.current = showOverlay;

  // When playback ends (and autoplay is off), keep the overlay on screen.
  useEffect(() => {
    if (phase !== "playing") return;
    showOverlayRef.current?.();
  }, [phase]);

  useEffect(() => {
    showOverlay();
    return () => {
      if (overlayTimer.current !== null) window.clearTimeout(overlayTimer.current);
    };
  }, [showOverlay]);

  useEffect(() => {
    const restoreControls = () => {
      if (phase === "picker") return;
      setEmbedControls(false);
      restorePlaybackFocus();
      showOverlay();
    };
    window.addEventListener("singtv:fullscreenexit", restoreControls);
    return () => window.removeEventListener("singtv:fullscreenexit", restoreControls);
  }, [phase, restorePlaybackFocus, showOverlay]);

  const sendCommand = useCallback(
    (cmd: "play" | "pause" | "seek" | "mute" | "volume", value?: number | boolean) => {
      if (!frameRef.current || phase === "error") return false;
      if (service.type === "vidup" || (service.type === "vidfast" && (controlsBlocked || accessDeniedRef.current || manualFallbackRef.current))) {
        activatePlayerControls();
        return false;
      }
      if (service.type === "vidfast" && !mediaReadyRef.current) {
        setControlNotice("VidFast is loading media. App controls will be available when the player is ready.");
        return false;
      }
      if (service.type === "vidfast") {
        // A second press while the first is awaiting a reply must not send
        // duplicate transport/audio requests or reset its acknowledgement.
        const pending = pendingCommands.current;
        if ((cmd === "play" || cmd === "pause") && (pending.has("play") || pending.has("pause"))) return false;
        if ((cmd === "mute" || cmd === "volume") && pending.has(cmd)) return false;
      }
      const id = sendPlayerCommand(service, frameRef.current, cmd, value);
      if (service.type === "vidfast" && id) {
        const previous = pendingCommands.current.get(cmd);
        if (previous) window.clearTimeout(previous.timer);
        const timer = window.setTimeout(() => {
          manualFallbackRef.current = true;
          activatePlayerControls("VidFast did not confirm the control. Switched to its built-in TV controls.");
        }, COMMAND_TIMEOUT_MS);
        pendingCommands.current.set(cmd, { id, timer, value });
      }
      return service.type === "keepfast" || id !== null;
    },
    [service, phase, controlsBlocked, activatePlayerControls]
  );

  const seek = useCallback(
    (delta: number) => {
      const target = clampSeek(seekIntentRef.current ?? playerStateRef.current.currentTime, delta, playerStateRef.current.duration);
      if (sendCommand("seek", target)) {
        if (service?.type === "vidfast") seekIntentRef.current = target;
        else setPlayerState((s) => ({ ...s, currentTime: target }));
      }
      showOverlay();
    },
    [sendCommand, showOverlay, service]
  );

  // Hold-to-accelerate scrubbing: consecutive same-direction seek presses
  // (key-repeat while holding counts) grow the step: 10s → 30s → 60s → 5 min.
  const seekStreakRef = useRef<SeekStreak>({ ...SEEK_STREAK_RESET });
  const seekHeld = useCallback(
    (direction: -1 | 1) => {
      const now = Date.now();
      seekStreakRef.current = advanceSeekStreak(seekStreakRef.current, direction, now);
      seek(seekStreakRef.current.direction * seekStepForStreak(seekStreakRef.current.count));
    },
    [seek]
  );
  const resetSeekStreak = useCallback(() => {
    seekStreakRef.current = { ...SEEK_STREAK_RESET };
  }, []);
  const togglePlay = useCallback(() => {
    const cmd = playerStateRef.current.playing ? "pause" : "play";
    if (sendCommand(cmd) && service?.type !== "vidfast") {
      setPlayerState((s) => ({ ...s, playing: !s.playing }));
    }
    showOverlay();
  }, [sendCommand, showOverlay, service]);

  const toggleMute = useCallback(() => {
    const state = playerStateRef.current;
    const nextMuted = !(state.muted || state.volume === 0);
    if (sendCommand("mute", nextMuted)) {
      // Clearing muted cannot restore sound while the provider's volume is 0.
      if (!nextMuted && state.volume === 0) sendCommand("volume", audibleVolumeRef.current);
      if (service?.type !== "vidfast") setPlayerState((s) => ({ ...s, muted: nextMuted }));
    }
    showOverlay();
  }, [sendCommand, showOverlay, service]);

  const exitPlayback = useCallback(() => {
    flushPending();
    onExit();
  }, [flushPending, onExit]);

  const retryPlayback = useCallback(() => {
    setConnectionError(null);
    flushPending();
    pendingRef.current = null;
    setPlayerState((st) => ({ playing: false, currentTime: 0, duration: 0, muted: st.muted }));
    setRetryNonce((n) => n + 1);
    setPhase("loading");
    showOverlay();
  }, [flushPending, showOverlay]);

  // ---- hardware media keys forwarded by the Android shell
  useEffect(() => {
    const onPlayPause = () => togglePlay();
    const onPlay = () => { sendCommand("play"); showOverlay(); };
    const onPause = () => { sendCommand("pause"); showOverlay(); };
    const onForward = () => seek(10);
    const onRewind = () => seek(-10);
    const onNext = () => {
      if (phase === "picker") {
        onExit();
        return;
      }
      void goToNextEpisode();
    };
    window.addEventListener("singtv:mediaplaypause", onPlayPause);
    window.addEventListener("singtv:mediaplay", onPlay);
    window.addEventListener("singtv:mediapause", onPause);
    window.addEventListener("singtv:mediaforward", onForward);
    window.addEventListener("singtv:mediarewind", onRewind);
    window.addEventListener("singtv:medianext", onNext);
    return () => {
      window.removeEventListener("singtv:mediaplaypause", onPlayPause);
      window.removeEventListener("singtv:mediaplay", onPlay);
      window.removeEventListener("singtv:mediapause", onPause);
      window.removeEventListener("singtv:mediaforward", onForward);
      window.removeEventListener("singtv:mediarewind", onRewind);
      window.removeEventListener("singtv:medianext", onNext);
    };
  }, [togglePlay, goToNextEpisode, phase, onExit, sendCommand, showOverlay, seek]);

  // ---- key interception on the Player screen
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      const keys = [
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "Enter",
        " ",
        "Escape",
        "Backspace",
      ];
      const isBack = isBackKey(event);
      if (!keys.includes(event.key) && !isBack) return;
      if (isTextField(event.target)) return;
      if (embedControls && !isBack) {
        event.stopImmediatePropagation();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat && (isBack || isActivateKey(event))) return;
      if (embedControls && isBack) {
        setEmbedControls(false);
        showOverlay();
        return;
      }
      if (phase !== "picker") restorePlaybackFocus();

      if (isBack) {
        if (phase === "picker") {
          onExit(); // back to Details
          return;
        }
        if (!overlayVisible) {
          showOverlay(); // first Back shows the overlay
          return;
        }
        // with overlay visible: scrubber focused Back still exits
        exitPlayback();
        return;
      }

      if (!overlayVisible && (phase === "loading" || phase === "playing")) {
        // Wake controls first. Never activate a hidden Play/Next button.
        showOverlay();
        return;
      }
      showOverlay();

      if (phase !== "playing") {
        // Picker / error / unavailable states: arrows move nav, Enter activates.
        if (event.key === "ArrowUp" || event.key === "ArrowDown" || event.key === "ArrowLeft" || event.key === "ArrowRight") {
          nav.move(event.key === "ArrowUp" ? "up" : event.key === "ArrowDown" ? "down" : event.key === "ArrowLeft" ? "left" : "right");
          return;
        }
        if (isActivateKey(event)) {
          nav.currentElement()?.click();
        }
        return;
      }

      // Scrubber-focused left/right seeks (hold to accelerate: 10s → 30s → 60s → 5 min)
      const focusedEl = nav.currentElement();
      const onScrubber = focusedEl?.classList.contains("scrubber") ?? false;
      if (onScrubber && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        seekHeld(event.key === "ArrowLeft" ? -1 : 1);
        return;
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        resetSeekStreak();
        nav.move(event.key === "ArrowLeft" ? "left" : "right");
        return;
      }
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        resetSeekStreak();
        nav.move(event.key === "ArrowUp" ? "up" : "down");
        return;
      }
      if (isActivateKey(event)) {
        const el = nav.currentElement();
        if (el?.classList.contains("scrubber")) {
          togglePlay();
          return;
        }
        el?.click();
      }
    }
    window.addEventListener("keydown", onKeyDown, true); // capture: beat iframe-bound handlers
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [phase, overlayVisible, showOverlay, seekHeld, resetSeekStreak, togglePlay, exitPlayback, onExit, restorePlaybackFocus, embedControls]);

  // ---- render

  if (phase === "picker") {
    if (!item.imdbId) {
      // Season/episode listing needs the OMDb id; cannot pick without it.
      return (
        <div className="screen" aria-label="Episode picker">
          <div className="status-block">
            <h2 className="display-lg">Episodes unavailable</h2>
            <p className="body-lg muted">This show has no IMDb identifier, so episodes cannot be listed.</p>
            <button className="btn focusable is-focused" onClick={onExit}>
              Back
            </button>
          </div>
        </div>
      );
    }
    return (
      <EpisodePicker
        item={item}
        totalSeasons={seasonCount(item.totalSeasons)}
        imdbId={item.imdbId}
        onSelect={(s, e) => goToEpisode(s, e)}
      />
    );
  }

  return (
    <div className="player-screen" aria-label="Player" data-embed-controls={embedControls}>
      {embedUrl ? (
        <iframe
          key={`${retryNonce}-${season ?? 0}-${episode ?? 0}`}
          ref={frameRef}
          className="player-frame"
          title={`${item.title} player`}
          tabIndex={-1}
          referrerPolicy="strict-origin-when-cross-origin"
          allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
          allowFullScreen
          onLoad={() => {
            setPhase((p) => (p === "loading" ? "playing" : p));
          }}
          onError={() => setPhase("error")}
        />
      ) : (
        <div className="status-block" style={{ margin: "auto" }}>
          <h2 className="display-lg">Playback unavailable</h2>
          <p className="body-lg muted">This title has no playable id.</p>
          <FocusButton focusId="player-unavailable-back" screen="player" onClick={onExit}>
            Back
          </FocusButton>
        </div>
      )}

      {phase === "loading" && embedUrl && (
        <div className="player-loading" role="status">
          <div className="spinner" aria-hidden />
        </div>
      )}

      {phase === "error" && (
        <div className="player-loading">
          <div className="status-block glass" style={{ padding: 32 }}>
            <h2 className="display-lg">{connectionError?.heading ?? "Player failed to load"}</h2>
            <p className="body-lg muted">{connectionError?.message ?? "Try again or choose another player."}</p>
            {connectionError && <p className="body-sm muted connection-detail">{connectionError.detail}</p>}
            <div className="error-actions">
              <FocusButton
                focusId="player-retry"
                screen="player"
                className="btn btn-primary"
                onClick={retryPlayback}
              >
                Retry
              </FocusButton>
              {loadServiceConfig().services.filter((s) => s.id !== service.id).map((alternativeService) => (
                <FocusButton key={alternativeService.id} focusId={`player-switch-${alternativeService.id}`} screen="player" onClick={() => {
                  setActiveService(alternativeService.id);
                  setService(alternativeService);
                  retryPlayback();
                }}>Try {alternativeService.name}</FocusButton>
              ))}
              <FocusButton focusId="player-error-back" screen="player" onClick={exitPlayback}>
                Back
              </FocusButton>
            </div>
          </div>
        </div>
      )}

      {embedControls && phase !== "error" && (
        <div className="player-embed-return" role="status">
          <button className="btn" onClick={() => { setEmbedControls(false); showOverlay(); }}>Back to app controls</button>
          <span>{controlNotice && <span className="player-embed-reason">{controlNotice} </span>}Use the remote to select {service.name}’s controls. Press Back to return.</span>
        </div>
      )}
      {embedUrl && phase !== "error" && !embedControls && (
        <Overlay
          state={playerState}
          visible={overlayVisible}
          onTogglePlay={togglePlay}
          onBack={exitPlayback}
          onToggleMute={toggleMute}
          onNextEpisode={goToNextEpisode}
          canNext={kind === "tv" && season != null && episode != null}
          nativeOnly={service.type === "vidup"}
          onPlayerControls={service.type !== "keepfast" ? () => activatePlayerControls() : undefined}
          controlNotice={controlNotice}
        />
      )}
    </div>
  );
}

