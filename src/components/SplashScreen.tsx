/**
 * Splash / loading screen.
 *
 * Shows the Sing TV logo with a soft pulse and a mint progress bar while the
 * app boots (fonts/images warm, first paint of Home). Renders for a minimum
 * beat so the brand reads on TV, then fades out. Pure CSS animation — cheap
 * on TV hardware.
 */
import { useEffect, useState } from "react";
import { Logo } from "./Logo";

interface SplashScreenProps {
  /** Called when the splash has fully faded out. */
  onDone: () => void;
  /** Minimum visible time in ms (brand beat). */
  minimumMs?: number;
}

export function SplashScreen({ onDone, minimumMs = 1400 }: SplashScreenProps) {
  const [fading, setFading] = useState(false);

  useEffect(() => {
    const fadeTimer = window.setTimeout(() => setFading(true), minimumMs);
    const doneTimer = window.setTimeout(onDone, minimumMs + 400); // 400ms fade
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, [minimumMs, onDone]);

  return (
    <div className={`splash${fading ? " fading" : ""}`} role="status" aria-label="Sing TV is starting">
      <div className="splash-inner">
        <Logo size={72} tagline="Discovery" />
        <div className="splash-bar" aria-hidden>
          <div className="splash-bar-fill" />
        </div>
        <p className="splash-hint muted">Use your remote — arrows to move, Enter to select</p>
      </div>
    </div>
  );
}
