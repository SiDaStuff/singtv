/**
 * Play-service registry.
 *
 * A "service" describes one embed provider. Three types are built in:
 * - keepfast: https://keepfast.st/embed/movie/{tmdbId} | ?imdb=…
 *             https://keepfast.st/embed/tv/{tmdbId}/{s}/{e} | ?imdb=…&season=..&episode=..
 *             commands: {type:'KF_CMD', cmd, value}
 * - vidfast:  https://player.vidfast.vc/movie/{id}?autoPlay=true…
 *             https://player.vidfast.vc/tv/{id}/{s}/{e}?…
 *             {id} is IMDB ("tt…") or TMDB (numeric); commands: {command, time, level, muted}
 * - vidup:    https://vidup.cx/movie/{id} or /tv/{id}/{s}/{e}
 *             PLAYER_EVENT and MEDIA_DATA, with controls inside the embed.
 */

import type { TitleType } from "./models";

export interface PlayService {
  id: string;
  name: string;
  type: "keepfast" | "vidfast" | "vidup";
  baseUrl: string;
}

export interface ServiceConfig {
  activeService: string;
  services: PlayService[];
  _updated?: string;
}

const VIDUP_ORIGIN = "https://vidup.cx";

export const DEFAULT_SERVICES: PlayService[] = [
  { id: "keepfast", name: "KeepFast", type: "keepfast", baseUrl: "https://keepfast.st/embed/" },
  { id: "vidfast", name: "VidFast", type: "vidfast", baseUrl: "https://player.vidfast.vc/" },
  { id: "vidup", name: "VidUp", type: "vidup", baseUrl: VIDUP_ORIGIN + "/" },
];

export interface EmbedSource {
  kind: TitleType;
  tmdbId?: number;
  imdbId?: string | null;
  season?: number;
  episode?: number;
}

export interface EmbedParams {
  /** resume time in seconds */
  t?: number;
  autoplay?: boolean;
  color?: string;
  /** Subtitle language code. */
  sub?: string;
  /** Auto-advance to the next episode when one ends. */
  autonext?: boolean;
  nextButton?: boolean;
}

// ---------------------------------------------------------------- settings

const SETTINGS_KEY = "singtv:service-config";

let activeConfig: ServiceConfig | null = null;

function defaultConfig(): ServiceConfig {
  return { activeService: DEFAULT_SERVICES[0]!.id, services: DEFAULT_SERVICES };
}

function readStoredConfig(): ServiceConfig | null {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return null;
    const cfg = JSON.parse(raw) as ServiceConfig;
    if (cfg && Array.isArray(cfg.services) && cfg.services.length > 0) {
      // Older installs persist the whole list, including the selected provider.
      const missing = DEFAULT_SERVICES.filter((s) => !cfg.services.some((saved) => saved.id === s.id));
      return { ...cfg, services: [...cfg.services, ...missing] };
    }
    return null;
  } catch {
    return null;
  }
}

function storeConfig(cfg: ServiceConfig): void {
  activeConfig = cfg;
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(cfg));
  } catch {
    /* storage unavailable — config stays in memory for this session */
  }
}

/**
 * Load the persisted config (localStorage). Falls back to built-in defaults.
 * Called at app launch so the player screen resolves the service synchronously.
 */
export function loadServiceConfig(): ServiceConfig {
  if (!activeConfig) {
    activeConfig = readStoredConfig() ?? defaultConfig();
  }
  return activeConfig;
}

/** Persist the given config (used by the in-app settings screen). */
export function saveServiceConfig(cfg: ServiceConfig): void {
  storeConfig(cfg);
}

export function getActiveService(config: ServiceConfig = activeConfig ?? loadServiceConfig()): PlayService {
  return (
    config.services.find((s) => s.id === config.activeService) ??
    config.services[0] ??
    DEFAULT_SERVICES[0]!
  );
}

/** Set the active service and persist. */
export function setActiveService(id: string, config: ServiceConfig = loadServiceConfig()): ServiceConfig {
  if (!config.services.some((s) => s.id === id)) return config;
  const next = { ...config, activeService: id };
  storeConfig(next);
  return next;
}

/** Test-only: clear the in-memory cached config (keeps stored settings). */
export function __resetConfigForTests(): void {
  activeConfig = null;
}

// ------------------------------------------------------------ embed building

/** A generic service id accepted by most embed providers. */
function genericId(source: EmbedSource): string | null {
  if (source.tmdbId != null) return String(source.tmdbId);
  if (source.imdbId) return source.imdbId;
  return null;
}

/** Build the movie/episode embed URL for a given service. */
export function buildServiceEmbedUrl(
  service: PlayService,
  source: EmbedSource,
  params: EmbedParams = {}
): string {
  const base = service.baseUrl.endsWith("/") ? service.baseUrl : service.baseUrl + "/";
  const url = new URL(base);
  // Old saved settings point at aliases which now redirect to the player
  // subdomain. postMessage needs the final origin, not the redirect's origin.
  if (service.type === "vidfast" && VIDFAST_LEGACY_ORIGINS.includes(url.origin)) {
    url.host = "player.vidfast.vc";
  }

  if (service.type === "keepfast") {
    // .../movie/{tmdbId} | .../movie?imdb=tt… ; .../tv/{tmdbId}/{s}/{e} | ?imdb=…
    if (source.kind === "movie") {
      if (source.tmdbId != null) {
        url.pathname += `movie/${source.tmdbId}`;
      } else if (source.imdbId) {
        url.pathname += "movie";
        url.searchParams.set("imdb", source.imdbId);
      } else throw new Error("keepfast movie embed: no id");
    } else {
      if (source.tmdbId != null && source.season != null && source.episode != null) {
        url.pathname += `tv/${source.tmdbId}/${source.season}/${source.episode}`;
      } else if (source.imdbId) {
        url.pathname += "tv";
        url.searchParams.set("imdb", source.imdbId);
        if (source.season != null) url.searchParams.set("season", String(source.season));
        if (source.episode != null) url.searchParams.set("episode", String(source.episode));
      } else throw new Error("keepfast tv embed: no id");
    }
    if (params.t != null && params.t > 0) url.searchParams.set("t", String(Math.floor(params.t)));
    if (params.autoplay != null) url.searchParams.set("autoplay", params.autoplay ? "1" : "0");
    if (params.color) url.searchParams.set("color", params.color.replace(/^#/, ""));
    if (params.sub) url.searchParams.set("sub", params.sub);
    if (source.kind === "series" && params.autonext != null) {
      if (params.autonext) url.searchParams.set("autonext", "");
      else url.searchParams.delete("autonext");
    }
  } else {
    // VidFast and VidUp: /movie/{id}?autoPlay=true&startAt=…&theme=…
    //          /tv/{id}/{s}/{e}?autoPlay=true&nextButton=true&autoNext=true…
    const id = genericId(source);
    if (!id) throw new Error(service.type + " embed: no id");
    if (source.kind === "movie") {
      url.pathname += `movie/${id}`;
    } else {
      if (source.season == null || source.episode == null) {
        throw new Error(service.type + " tv embed needs season and episode");
      }
      url.pathname += `tv/${id}/${source.season}/${source.episode}`;
      url.searchParams.set("nextButton", String(params.nextButton ?? true));
      url.searchParams.set("autoNext", params.autonext === false ? "false" : "true");
    }
    url.searchParams.set("autoPlay", params.autoplay === false ? "false" : "true");
    if (service.type === "vidfast") {
      url.searchParams.set("remote", "true");
      url.searchParams.set("fullscreenBehavior", "external");
    }
    if (params.sub) url.searchParams.set("sub", params.sub);
    if (params.t != null && params.t > 0) url.searchParams.set("startAt", String(Math.floor(params.t)));
    if (params.color) url.searchParams.set("theme", params.color.replace(/^#/, ""));
  }

  return url.toString();
}

// -------------------------------------------------------------- player I/O

export type PlayerCommand = "play" | "pause" | "seek" | "volume" | "mute" | "getStatus";
let requestSequence = 0;

/**
 * Target origin for postMessage: the origin of the iframe's current src when
 * it is an allowed embed origin, otherwise the service's own base URL origin.
 * Never "*".
 */
export function commandTargetOrigin(
  service: PlayService,
  frame: HTMLIFrameElement | null
): string | null {
  const allowed = playerOrigins(service);
  if (allowed.length === 0) return null;
  const src = frame?.src;
  if (src) {
    try {
      const origin = new URL(src).origin;
      if (allowed.includes(origin)) return origin;
    } catch {
      /* fall through */
    }
  }
  try {
    const url = new URL(service.baseUrl);
    if (service.type === "vidfast" && VIDFAST_LEGACY_ORIGINS.includes(url.origin)) {
      url.host = "player.vidfast.vc";
    }
    const origin = url.origin;
    if (allowed.includes(origin)) return origin;
  } catch {
    /* fall through */
  }
  return allowed[0] ?? null;
}

/** Send a command to the embed in the shape its provider expects. */
export function sendPlayerCommand(
  service: PlayService,
  frame: HTMLIFrameElement | null,
  cmd: PlayerCommand,
  value?: number | boolean
): string | null {
  if (!frame?.contentWindow || service.type === "vidup") return null;
  const targetOrigin = commandTargetOrigin(service, frame);
  if (!targetOrigin) return null;
  if (service.type === "keepfast") {
    frame.contentWindow.postMessage({ type: "KF_CMD", cmd, value }, targetOrigin);
    return null;
  }
  // https://docs.vidfast.vc/cmds: only send documented fields. Playback
  // commands require the embedding website's external-controls permission.
  const requestId = `singtv-${++requestSequence}`;
  const payload: Record<string, unknown> = { command: cmd, requestId };
  const playerId = frame.src ? new URL(frame.src).searchParams.get("playerId") : null;
  if (playerId) payload.playerId = playerId;
  if (cmd === "seek") payload.time = value;
  else if (cmd === "volume") payload.level = value;
  else if (cmd === "mute") payload.muted = value;
  frame.contentWindow.postMessage(payload, targetOrigin);
  return requestId;
}

/**
 * Previous VidFast aliases, retained to migrate saved service settings.
 * Current player docs use player.vidfast.vc as the browser-facing origin.
 */
const VIDFAST_LEGACY_ORIGINS = [
  "https://vidfast.pro",
  "https://vidfast.in",
  "https://vidfast.io",
  "https://vidfast.me",
  "https://vidfast.net",
  "https://vidfast.pm",
  "https://vidfast.xyz",
  "https://vidfast.vc",
  "https://vidfast.bz",
];
export const VIDFAST_ORIGINS = ["https://player.vidfast.vc", ...VIDFAST_LEGACY_ORIGINS];

/** Origins allowed to post PLAYER_EVENT / MEDIA_DATA into the app. */
export function playerOrigins(service: PlayService): string[] {
  if (service.type === "vidup") return [VIDUP_ORIGIN];
  if (service.type === "vidfast") return VIDFAST_ORIGINS;
  try {
    const u = new URL(service.baseUrl);
    return [u.origin];
  } catch {
    return [];
  }
}

const VIDUP_EVENTS = new Set(["play", "pause", "timeupdate", "seeked", "playerstatus", "ended"]);

/** Validate the playback sample before using it to resolve an IMDb embed's TMDB id. */
export function vidUpEventId(
  data: Record<string, unknown>,
  kind: "movie" | "tv",
  season?: number,
  episode?: number
): number | null {
  const { event, tmdbId, mediaType, currentTime, duration } = data;
  if (typeof event !== "string" || !VIDUP_EVENTS.has(event) || mediaType !== kind) return null;
  if (typeof tmdbId !== "number" || !Number.isSafeInteger(tmdbId) || tmdbId <= 0) return null;
  if (kind === "tv" && ((data.season != null && data.season !== season) ||
      (data.episode != null && data.episode !== episode))) return null;
  if (typeof currentTime !== "number" || !Number.isFinite(currentTime) || currentTime < 0 ||
      typeof duration !== "number" || !Number.isFinite(duration) || duration < 0) return null;
  return tmdbId;
}

/** Parse a raw message event into a player event, filtered by service origin. */
export function parseServicePlayerMessage(
  service: PlayService,
  event: MessageEvent,
  frame?: HTMLIFrameElement | null
): { type: string; data: Record<string, unknown> } | null {
  // Require a known embed origin: messages with an empty/opaque origin (e.g.
  // sandboxed frames or synthetic events) are never trusted.
  const origin = event.origin;
  if (!origin || !playerOrigins(service).includes(origin)) return null;
  if ((service.type === "vidfast" || service.type === "vidup") && frame !== undefined &&
      (!frame?.contentWindow || event.source !== frame.contentWindow || origin !== commandTargetOrigin(service, frame))) return null;
  const raw = event.data as { type?: unknown; data?: unknown } | null;
  if (!raw || typeof raw !== "object") return null;
  if (raw.type !== "PLAYER_EVENT" && raw.type !== "MEDIA_DATA") return null;
  if (!raw.data || typeof raw.data !== "object" || Array.isArray(raw.data)) return null;
  if (service.type === "vidfast" && frame && raw.type === "PLAYER_EVENT") {
    const playerId = new URL(frame.src).searchParams.get("playerId");
    if (playerId && (raw.data as Record<string, unknown>).playerId !== playerId) return null;
  }
  return raw as { type: string; data: Record<string, unknown> };
}
