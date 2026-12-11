/**
 * Settings screen — D-pad provider switching.
 *
 * Lists the available play services; Enter activates the focused one and
 * persists the choice to localStorage (used at every subsequent app launch
 * and by the player screen immediately). Back returns to the previous screen.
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

interface SettingsScreenProps {
  onBack: () => void;
}

export function SettingsScreen({ onBack }: SettingsScreenProps) {
  useFocusRestore("settings", "settings-back");
  const [config, setConfig] = useState(() => loadServiceConfig());

  const choose = (id: string) => {
    setConfig(setActiveService(id));
  };

  return (
    <div className="screen" aria-label="Settings">
      <div className="top-bar">
        <Logo size={36} tagline="Settings" />
        <div className="spacer" />
        <FocusButton focusId="settings-back" screen="settings" onClick={onBack} ariaLabel="Back">
          ← Back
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
              <ServiceOption
                key={s.id}
                service={s}
                active={active}
                onChoose={() => choose(s.id)}
              />
            );
          })}
        </div>

        <p className="muted settings-hint">
          Current active: <strong className="brand-accent">
            {config.services.find((s) => s.id === config.activeService)?.name ?? "—"}
          </strong>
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
