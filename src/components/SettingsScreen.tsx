/**
 * Settings screen — D-pad friendly configuration.
 *
 * - Play service (keepfast/vidfast)
 * - Playback & accessibility prefs (autoplay next, subtitle language, reduced motion)
 * - Data (clear Continue Watching) + About/diagnostics + restart hint
 *
 * Every change applies immediately and is persisted to localStorage.
 */
import { useState } from "react";
import { FocusButton } from "./FocusButton";
import { Logo } from "./Logo";
import { useFocusRestore } from "../hooks/useFocusRestore";
import {
  loadServiceConfig,
  setActiveService,
  type PlayService,
} from "../lib/services";
import { clearProgress, continueWatching } from "../lib/progress";
import { loadPrefs, savePrefs, SUBTITLE_LANGUAGES, type Prefs } from "../lib/prefs";
import { apiMode } from "../lib/omdb";
import { hasTmdbKey } from "../lib/tmdb";
import { platform } from "../lib/platform";

interface SettingsScreenProps {
  onBack: () => void;
}

export function SettingsScreen({ onBack }: SettingsScreenProps) {
  useFocusRestore("settings", "settings-back");
  const [config, setConfig] = useState(() => loadServiceConfig());
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs());
  const [cwCount, setCwCount] = useState(() => continueWatching().length);
  const [dataNote, setDataNote] = useState<string | null>(null);

  const choose = (id: string) => {
    setConfig(setActiveService(id));
  };

  const patchPrefs = (patch: Partial<Prefs>) => {
    setPrefs(savePrefs(patch));
  };

  const cycleSubtitle = () => {
    const idx = SUBTITLE_LANGUAGES.findIndex((l) => l.code === prefs.subtitle);
    const next = SUBTITLE_LANGUAGES[(idx + 1) % SUBTITLE_LANGUAGES.length]!;
    patchPrefs({ subtitle: next.code });
  };

  const subtitleLabel =
    SUBTITLE_LANGUAGES.find((l) => l.code === prefs.subtitle)?.label ?? "Off";

  const clearHistory = () => {
    const count = continueWatching().length;
    clearProgress();
    setCwCount(0);
    setDataNote(count > 0 ? `Cleared ${count} Continue Watching item${count === 1 ? "" : "s"}.` : "History is already empty.");
  };

  const activeMode = apiMode();
  const apiLabel =
    activeMode === "proxy" ? "Proxy (key server-side)" : activeMode === "direct" ? "Direct (build-time key)" : "Not configured";

  return (
    <div className="screen" aria-label="Settings">
      <div className="top-bar">
        <Logo size={36} tagline="Settings" />
        <div className="spacer" />
        <FocusButton focusId="settings-back" screen="settings" onClick={onBack} ariaLabel="Back">
          Back
        </FocusButton>
      </div>

      <div className="settings-body">
        <h2 className="title-md">Play service</h2>
        <p className="muted settings-hint">
          Choose which embed provider plays titles. Applies immediately and on every future launch.
        </p>

        <div className="settings-list">
          {config.services.map((s) => {
            const active = s.id === config.activeService;
            return (
              <ServiceOption key={s.id} service={s} active={active} onChoose={() => choose(s.id)} />
            );
          })}
        </div>
        <p className="muted settings-hint">
          Current active:{" "}
          <strong className="brand-accent">
            {config.services.find((s) => s.id === config.activeService)?.name ?? "—"}
          </strong>
        </p>

        <h2 className="title-md">Playback &amp; accessibility</h2>
        <div className="settings-list">
          <FocusButton
            focusId="settings-autoplay"
            screen="settings"
            group="settings-prefs"
            className={`settings-option focusable${prefs.autoplayNext ? " active" : ""}`}
            onClick={() => patchPrefs({ autoplayNext: !prefs.autoplayNext })}
            ariaLabel={`Autoplay next episode: ${prefs.autoplayNext ? "on" : "off"}`}
          >
            <span className="so-name">Autoplay next episode</span>
            <span className="so-badge is-active">{prefs.autoplayNext ? "On" : "Off"}</span>
          </FocusButton>
          <FocusButton
            focusId="settings-subtitle"
            screen="settings"
            group="settings-prefs"
            className="settings-option focusable"
            onClick={cycleSubtitle}
            ariaLabel={`Subtitle language: ${subtitleLabel}`}
          >
            <span className="so-name">Subtitles</span>
            <span className="so-badge is-active">{subtitleLabel}</span>
          </FocusButton>
          <FocusButton
            focusId="settings-reduce-motion"
            screen="settings"
            group="settings-prefs"
            className={`settings-option focusable${prefs.reduceMotion ? " active" : ""}`}
            onClick={() => patchPrefs({ reduceMotion: !prefs.reduceMotion })}
            ariaLabel={`Reduce motion: ${prefs.reduceMotion ? "on" : "off"}`}
          >
            <span className="so-name">Reduce motion</span>
            <span className="so-badge is-active">{prefs.reduceMotion ? "On" : "Off"}</span>
          </FocusButton>
        </div>

        <h2 className="title-md">Data</h2>
        <div className="settings-list">
          <FocusButton
            focusId="settings-clear-history"
            screen="settings"
            group="settings-data"
            className="settings-option focusable"
            onClick={clearHistory}
            ariaLabel="Clear Continue Watching history"
          >
            <span className="so-name">Clear Continue Watching</span>
            <span className="so-type">{cwCount} saved</span>
          </FocusButton>
          <FocusButton
            focusId="settings-reload"
            screen="settings"
            group="settings-data"
            className="settings-option focusable"
            onClick={() => platform.reload()}
            ariaLabel="Reload app"
          >
            <span className="so-name">Reload app</span>
            <span className="so-type">Restart</span>
          </FocusButton>
        </div>
        {dataNote && (
          <p className="body-sm muted" role="status">
            {dataNote}
          </p>
        )}

        <h2 className="title-md">About &amp; diagnostics</h2>
        <dl className="settings-diagnostics">
          <dt>Version</dt>
          <dd>{typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "dev"}</dd>
          <dt>Runtime</dt>
          <dd>{platform.isAndroid ? "Fire TV / Android shell" : platform.isNative ? "Native WebView" : "Browser"}</dd>
          <dt>Metadata API</dt>
          <dd>{apiLabel}</dd>
          <dt>TMDB discovery</dt>
          <dd>{hasTmdbKey() ? "Enabled" : "Off (using curated picks)"}</dd>
          <dt>Continue Watching</dt>
          <dd>{cwCount} item{cwCount === 1 ? "" : "s"}</dd>
        </dl>
        <p className="muted settings-hint">
          Escape hatch: press <span className="key">Enter</span> three times, then{" "}
          <span className="key">Back</span> three times to reload the app from any screen.
        </p>
      </div>

      <div className="hint-bar">
        <span>
          <span className="key">Enter</span>Activate
        </span>
        <span>
          <span className="key">Esc</span>Back
        </span>
      </div>
    </div>
  );
}

function ServiceOption({
  service,
  active,
  onChoose,
}: {
  service: PlayService;
  active: boolean;
  onChoose: () => void;
}) {
  return (
    <FocusButton
      focusId={`settings-svc-${service.id}`}
      screen="settings"
      group="settings-list"
      className={`settings-option focusable${active ? " active" : ""}`}
      onClick={onChoose}
      ariaLabel={`${service.name}${active ? " (active)" : ""}`}
    >
      <span className="so-name">{service.name}</span>
      <span className="so-type">{service.type}</span>
      <span className={`so-badge${active ? " is-active" : ""}`}>{active ? "Active" : "Activate"}</span>
    </FocusButton>
  );
}
