/**
 * Sing TV logo — inline SVG wordmark + mark.
 *
 * The mark is a mint rounded-square with a "sine wave" cut (a play-triangle
 * merged with a sound wave arc), reading as both "S" and media playback.
 * Pure SVG, no raster assets, scales crisply on TV hardware.
 */
interface LogoProps {
  /** Overall height in px. */
  size?: number;
  /** Show the "SingTV" wordmark next to the mark. */
  wordmark?: boolean;
  /** Subtitle line under the wordmark. */
  tagline?: string;
}

export function Logo({ size = 40, wordmark = true, tagline }: LogoProps) {
  return (
    <span className="logo" style={{ '--logo-size': `${size}px` } as React.CSSProperties}>
      <svg
        className="logo-mark"
        width={size}
        height={size}
        viewBox="0 0 64 64"
        aria-hidden
      >
        <defs>
          <linearGradient id="singtv-logo-g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#a8f0df" />
            <stop offset="1" stopColor="#6fd0ba" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#singtv-logo-g)" />
        {/* sine wave + play hint */}
        <path
          d="M14 40 Q22 26 30 40 T46 40"
          fill="none"
          stroke="#06251d"
          strokeWidth="5.5"
          strokeLinecap="round"
        />
        <circle cx="46" cy="24" r="4.5" fill="#06251d" />
      </svg>
      {wordmark && (
        <span className="logo-text">
          <span className="logo-word">
            Sing<span className="brand-accent">TV</span>
          </span>
          {tagline && <span className="logo-tagline">{tagline}</span>}
        </span>
      )}
    </span>
  );
}
