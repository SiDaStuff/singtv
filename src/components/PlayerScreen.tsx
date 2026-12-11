/**
 * Player screen: keepfast.st embed, always-fullscreen, D-pad overlay.
 *
 * Route args: kind = "movie" | "tv", id = item id (omdb:tt…).
 * For tv: a season→episode picker (spatial nav) precedes playback; the
 * season list comes from the item's totalSeasons (OMDb) and each season's
 * episode list (with titles) is fetched from OMDb's season endpoint and
 * cached in memory. Back from the picker returns to Details. During playback
 * Back shows the overlay, then exits. Progress is keyed per-episode.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFocusable } from "../hooks/useFocusable";
import { useFocusRestore } from "../hooks/useFocusRestore";
import { nav } from "../lib/spatialNav";
import { getSeasonEpisodes, type EpisodeInfo } from "../lib/omdb";
import {
  applyPlayerEvent,
  advanceSeekStreak,
  clampSeek,
  formatTime,
  seekStepForStreak,
  SEEK_STREAK_RESET,
  type SeekStreak,
  type PlayerState,
} from "../lib/embed";
import {
  loadServiceConfig,
  getActiveService,
  buildServiceEmbedUrl,
  sendPlayerCommand,
  parseServicePlayerMessage,
  type PlayService,
} from "../lib/services";
import { loadProgress, upsertProgress, progressKey, type ProgressRecord } from "../lib/progress";
import type { TitleDetails } from "../lib/models";

const OVERLAY_TIMEOUT_MS = 3500;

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
  onSeek: (delta: number) => void;
  onBack: () => void;
}

function Overlay({ state, visible, onTogglePlay, onBack }: OverlayProps) {
  const progress = state.duration > 0 ? state.currentTime / state.duration : 0;
  const remaining = Math.max(0, state.duration - state.currentTime);
  return (
    <div className={`player-overlay${visible ? " visible" : ""}`} aria-hidden={!visible}>
      <div className="overlay-top">
        <OverlayButton focusId="player-back" label="← Back" onClick={onBack} group="player" />
      </div>
      <div className="overlay-bottom">
        <OverlayButton
          focusId="player-playpause"
          label={state.playing ? "❚❚ Pause" : "▶ Play"}
          onClick={onTogglePlay}
          group="player"
        />
        <div className="scrubber-wrap">
          <Scrubber focused={visible} progress={progress} />
          <div className="scrubber-times">
            <span>{formatTime(state.currentTime)}</span>
            <span>-{formatTime(remaining)}</span>
          </div>
        </div>
        <OverlayButton
          focusId="player-mute"
          label="🔇 Mute"
          onClick={() => {
            /* volume control via KF_CMD handled in host */
          }}
          group="player"
          command="mute"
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
  command,
}: {
  focusId: string;
  label: string;
  onClick: () => void;
  group?: string;
  command?: "mute";
}) {
  const { ref, focused } = useFocusable({ id: focusId, screen: "player", group });
  return (
    <button
      ref={ref as React.RefCallback<HTMLButtonElement>}
      className={`btn overlay-btn focusable${focused ? " is-focused" : ""}`}
      onClick={() => {
        onClick();
        if (command === "mute") {
          // handled by host through a custom event; simple approach:
          window.dispatchEvent(new CustomEvent("singtv:mute"));
        }
      }}
    >
      {label}
    </button>
  );
}

function Scrubber({
  focused,
  progress,
}: {
  focused: boolean;
  progress: number;
}) {
  const { ref, focused: isFocused } = useFocusable({
    id: "player-scrubber",
    screen: "player",
    group: "player",
  });
  const active = focused && isFocused;
  return (
    <button
      ref={ref as React.RefCallback<HTMLButtonElement>}
      className={`scrubber focusable${active ? " is-focused" : ""}`}
      aria-label="Seek bar. Left and right seek; hold to accelerate from 10 seconds up to 5 minutes."
      onClick={() => {
        /* select on the scrubber toggles play/pause via host */
        window.dispatchEvent(new CustomEvent("singtv:scrubber-select"));
      }}
    >
      <div className="scrubber-track">
        <div className="scrubber-fill" style={{ width: `${Math.min(100, progress * 100)}%` }} />
      </div>
      {active && <div className="scrubber-hint">← hold: 10s→5min · →</div>}
      {/* seek targets come through the host key handler */}
      <span data-onseek="seek" style={{ display: "none" }} />
    </button>
  );
}

// ------------------------------------------------------------------ screen

export function PlayerScreen({ target, onExit }: PlayerScreenProps) {
  const { item, kind } = target;
  const [phase, setPhase] = useState<Phase>(item.type === "series" && !target.episode ? "picker" : "loading");
  const [season, setSeason] = useState<number | undefined>(target.season);
  const [episode, setEpisode] = useState<number | undefined>(target.episode);
  const [playerState, setPlayerState] = useState<PlayerState>({ playing: false, currentTime: 0, duration: 0 });
  const [overlayVisible, setOverlayVisible] = useState(true);
  // Resume position for THIS episode (per-episode progress key).
  const [resumeSeconds] = useState<number>(() => {
    const key = progressKey(item.id, target.season, target.episode);
    const rec: ProgressRecord | undefined = loadProgress().find((r) => r.id === key);
    return rec && rec.watched > 30 ? rec.watched : 0;
  });

  // Scope spatial nav to the player screen and default-focus Play/Pause.
  useEffect(() => {
    if (phase === "picker") return;
    nav.scopeScreen("player");
    if (!nav.current()) {
      nav.focus("player-playpause", { pushHistory: false });
    }
  }, [phase]);

  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const overlayTimer = useRef<number | null>(null);
  const playerStateRef = useRef(playerState);
  playerStateRef.current = playerState;

  const tmdbId = item.tmdbId ?? null;

  // The active play service (loaded at app launch, persisted in localStorage).
  const [service] = useState<PlayService | null>(() => getActiveService(loadServiceConfig()));

  const embedUrl = useMemo(() => {
    if (phase === "picker" || !service) return null;
    try {
      return buildServiceEmbedUrl(
        service,
        { kind: kind === "tv" ? "series" : "movie", tmdbId: tmdbId ?? undefined, imdbId: item.imdbId, season, episode },
        { autoplay: true, color: "83dfca", t: resumeSeconds || undefined }
      );
    } catch {
      return null;
    }
  }, [phase, service, kind, tmdbId, item.imdbId, season, episode, resumeSeconds]);

  // ---- progress tracker (PLAYER_EVENT fallback + MEDIA_DATA), per-episode keyed
  const progressId = progressKey(item.id, season, episode);
  const persistProgress = useCallback(
    (currentTime: number, duration: number, ended = false) => {
      if (currentTime <= 1) return;
      upsertProgress({
        id: progressId,
        type: item.type,
        title: item.title,
        watched: ended ? duration || currentTime : currentTime,
        duration: duration > 0 ? duration : null,
        last_updated: Date.now(),
        season,
        episode,
      });
    },
    [progressId, item.type, item.title, season, episode]
  );

  // ---- window message listener (filtered by the active service's origin)
  useEffect(() => {
    if (!service) return;
    const svc = service;
    function onMessage(event: MessageEvent): void {
      const parsed = parseServicePlayerMessage(svc, event);
      if (!parsed) return;
      if (parsed.type === "PLAYER_EVENT") {
        const data = parsed.data as {
          event?: string;
          currentTime?: number;
          duration?: number;
          playing?: boolean;
        };
        if (!data || typeof data.event !== "string") return;
        const next = applyPlayerEvent(playerStateRef.current, {
          event: data.event as never,
          currentTime: data.currentTime ?? playerStateRef.current.currentTime,
          duration: data.duration ?? playerStateRef.current.duration,
          playing: data.playing,
        });
        setPlayerState(next);
        if (data.event === "timeupdate" || data.event === "ended" || data.event === "playerstatus") {
          persistProgress(next.currentTime, next.duration, data.event === "ended");
        }
        if (data.event === "play" || data.event === "pause" || data.event === "seeked" || data.event === "playerstatus") {
          // frame is alive and responding — switch from loading to playing
          setPhase((p) => (p === "loading" ? "playing" : p));
        }
      } else if (parsed.type === "MEDIA_DATA") {
        // documented progress payload; persist directly
        if (parsed.data && typeof parsed.data === "object") {
          const d = parsed.data as Record<string, unknown>;
          const watched = Number(d.progress ?? d.currentTime ?? d.watched);
          const dur = Number(d.duration ?? d.runtime);
          if (Number.isFinite(watched) && watched > 0) {
            upsertProgress({
              id: progressId,
              type: item.type,
              title: item.title,
              watched,
              duration: Number.isFinite(dur) && dur > 0 ? dur : null,
              last_updated: Date.now(),
              season,
              episode,
            });
          }
        }
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [service, progressId, item.type, item.title, season, episode]);

  // vidfast may not push timeupdate events the way keepfast does — poll for
  // a status snapshot every 2s so the scrubber and progress keep moving.
  useEffect(() => {
    if (!service || service.type !== "vidfast" || phase !== "playing") return;
    const poll = window.setInterval(() => {
      sendPlayerCommand(service, frameRef.current, "getStatus");
    }, 2000);
    return () => window.clearInterval(poll);
  }, [service, phase]);

  // ---- overlay visibility
  const showOverlay = useCallback(() => {
    setOverlayVisible(true);
    if (overlayTimer.current !== null) window.clearTimeout(overlayTimer.current);
    overlayTimer.current = window.setTimeout(() => setOverlayVisible(false), OVERLAY_TIMEOUT_MS);
  }, []);

  useEffect(() => {
    showOverlay();
    return () => {
      if (overlayTimer.current !== null) window.clearTimeout(overlayTimer.current);
    };
  }, [showOverlay]);

  const sendCommand = useCallback(
    (cmd: "play" | "pause" | "seek" | "mute", value?: number) => {
      if (!service) return;
      sendPlayerCommand(service, frameRef.current, cmd, value);
    },
    [service]
  );

  const seek = useCallback(
    (delta: number) => {
      const target = clampSeek(playerStateRef.current.currentTime, delta, playerStateRef.current.duration);
      sendCommand("seek", target);
      setPlayerState((s) => ({ ...s, currentTime: target }));
      showOverlay();
    },
    [sendCommand, showOverlay]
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
    sendCommand(cmd);
    // optimistic; corrected by reported events
    setPlayerState((s) => ({ ...s, playing: !s.playing }));
    showOverlay();
  }, [sendCommand, showOverlay]);

  const exitPlayback = useCallback(() => {
    onExit();
  }, [onExit]);

  // ---- key interception on the Player screen
  useEffect(() => {
    function isTextField(el: Element | null): boolean {
      if (!el) return false;
      const tag = el.tagName.toLowerCase();
      return tag === "input" || tag === "textarea" || (el as HTMLElement).isContentEditable;
    }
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
      // Hardware Back on Vega/Android may surface as keyCode 27 (mapped to
      // Escape) or, on some keymaps, keyCode 8/46 with a non-standard key
      // name. Normalize before the key-name gate.
      const isBack = event.key === "Escape" || event.key === "Backspace" || event.keyCode === 27;
      if (!keys.includes(event.key) && !isBack) return;
      if (isTextField(event.target as Element)) return;
      event.preventDefault();
      event.stopPropagation();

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

      showOverlay();

      if (phase !== "playing") {
        // Picker: arrows move nav; Enter activates the focused episode pill.
        if (event.key === "ArrowUp" || event.key === "ArrowDown" || event.key === "ArrowLeft" || event.key === "ArrowRight") {
          nav.move(event.key === "ArrowUp" ? "up" : event.key === "ArrowDown" ? "down" : event.key === "ArrowLeft" ? "left" : "right");
          return;
        }
        if (event.key === "Enter" || event.key === " ") {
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
      if (event.key === "Enter" || event.key === " ") {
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
  }, [phase, overlayVisible, showOverlay, seekHeld, resetSeekStreak, togglePlay, exitPlayback, onExit]);

  // ---- focus guard: the remote must never focus into the embed.
  // If anything outside our overlay buttons/scrubber takes focus (the iframe
  // capturing D-pad, a WebView autofocus), steer focus back to the overlay.
  useEffect(() => {
    if (phase !== "playing" && phase !== "loading") return;
    function isInsideOverlay(el: Element | null): boolean {
      return !!el?.closest(".player-overlay");
    }
    function checkFocus(): void {
      const active = document.activeElement;
      if (active === document.body || active === null) return;
      if (active instanceof HTMLIFrameElement) {
        // The embed grabbed focus — pull it back to the overlay controls.
        nav.focus("player-playpause", { pushHistory: false });
        return;
      }
      if (!isInsideOverlay(active)) {
        nav.focus("player-playpause", { pushHistory: false });
      }
    }
    // focusin fires after focus lands; poll as belt-and-braces for WebViews
    // that move focus without events.
    document.addEventListener("focusin", checkFocus, true);
    const interval = window.setInterval(checkFocus, 1000);
    return () => {
      document.removeEventListener("focusin", checkFocus, true);
      window.clearInterval(interval);
    };
  }, [phase]);

  // mute via overlay button event
  useEffect(() => {
    function onMute(): void {
      sendCommand("mute");
    }
    window.addEventListener("singtv:mute", onMute);
    return () => window.removeEventListener("singtv:mute", onMute);
  }, [sendCommand]);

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
              ← Back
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
        onSelect={(s, e) => {
          setSeason(s);
          setEpisode(e);
          setPhase("loading");
        }}
      />
    );
  }

  return (
    <div className="player-screen" aria-label="Player">
      {embedUrl ? (
        <iframe
          ref={frameRef}
          className="player-frame"
          src={embedUrl}
          title={`${item.title} player`}
          tabIndex={-1}
          allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
          allowFullScreen
          onLoad={() => setPhase((p) => (p === "loading" ? "playing" : p))}
          onError={() => setPhase("error")}
        />
      ) : (
        <div className="status-block">
          <h2 className="display-lg">Playback unavailable</h2>
          <p className="body-lg muted">This title has no playable id.</p>
          <button className="btn focusable is-focused" onClick={onExit}>
            ← Back
          </button>
        </div>
      )}

      {phase === "loading" && (
        <div className="player-loading" role="status">
          <div className="spinner" aria-hidden />
        </div>
      )}

      {phase === "error" && (
        <div className="player-loading">
          <div className="status-block glass" style={{ padding: 32 }}>
            <h2 className="display-lg">Player failed to load</h2>
            <p className="body-lg muted">The embed could not be loaded. Check the network and try again.</p>
            <button className="btn focusable is-focused" onClick={onExit}>
              ← Back
            </button>
          </div>
        </div>
      )}

      {phase !== "error" && (
        <Overlay
          state={playerState}
          visible={overlayVisible}
          onTogglePlay={togglePlay}
          onSeek={seek}
          onBack={exitPlayback}
        />
      )}
    </div>
  );
}
