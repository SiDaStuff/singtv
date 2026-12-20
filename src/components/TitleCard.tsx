import { useState } from "react";
import { useFocusable } from "../hooks/useFocusable";
import type { Title } from "../lib/models";

/**
 * Poster image with styled gradient fallback when no image is available or
 * it fails to load. Lazy-loaded and async-decoded for low-power TV hardware.
 */
export function PosterImage({
  src,
  alt,
  className = "",
}: {
  src: string | null;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  if (!src || failed) {
    return (
      <div className={`img-fallback ${className}`} role="img" aria-label={alt}>
        <span className="if-mark" aria-hidden />
        <span className="if-title">{alt}</span>
      </div>
    );
  }
  return (
    <>
      {!loaded && <div className={`img-fallback img-pending ${className}`} aria-hidden />}
      <img
        src={src}
        alt={alt}
        className={className}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
    </>
  );
}

/** Landscape (16:9) variant used by Continue Watching cards. */
export function BackdropImage({ src, alt }: { src: string | null; alt: string }) {
  return <PosterImage src={src} alt={alt} className="backdrop-img" />;
}

interface TitleCardProps {
  title: Title;
  focusId: string;
  screen: string;
  group?: string;
  onSelect: (title: Title) => void;
}

export function TitleCard({ title, focusId, screen, group, onSelect }: TitleCardProps) {
  const { ref, focused } = useFocusable({
    id: focusId,
    screen,
    group,
  });

  return (
    <button
      ref={ref as React.RefCallback<HTMLButtonElement>}
      className={`card glass focusable focus-scale${focused ? " is-focused" : ""}`}
      onClick={() => onSelect(title)}
      aria-label={`${title.title}${title.year ? `, ${title.year}` : ""}`}
    >
      <div className="poster">
        <PosterImage src={title.posterUrl} alt={title.title} className="poster-img" />
        <div className="card-scrim" />
        <div className="card-overlay">
          <div className="t">{title.title}</div>
          <div className="s">
            <span className={`type-badge ${title.type === "series" ? "series" : ""}`}>
              {title.type === "series" ? "TV" : "Movie"}
            </span>
            {title.year && <span>{title.year}</span>}
            {title.rating && <span className="brand-accent">★ {title.rating}</span>}
          </div>
        </div>
      </div>
    </button>
  );
}
