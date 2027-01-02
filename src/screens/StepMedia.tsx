import { useState } from "react";
import { useApp } from "../app/AppContext";
import { text } from "../core/text";
import type { MediaKind, StepMedia } from "../data/shapes";
import { ImageIcon, VideoIcon } from "../shell/icons";

export const MEDIA_KINDS = ["image", "video"] as const;
export const MEDIA_ICONS = { image: ImageIcon, video: VideoIcon } as const;

/** What AI drew of a step: an image, or a short video that plays over and over. An icon in its place when it cannot be shown. */
export function StepMediaView({ media, step }: { media: StepMedia; step: string }) {
  const { data } = useApp();
  const [failedId, setFailedId] = useState<string | null>(null);
  const source = data.media(media);
  const label = text(`step_media.${media.kind}`, { step });
  const onError = () => setFailedId(media.id);
  if (!source || failedId === media.id)
    return <MediaBox kind={media.kind} label={text("step_media.missing", { media: label })} />;
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  if (media.kind === "image" || (still && source.still))
    return (
      <img
        key={media.id}
        className="step-media"
        src={media.kind === "image" ? source.url : source.still!}
        alt={label}
        loading="lazy"
        onError={onError}
      />
    );
  return (
    <video
      key={media.id}
      className="step-media"
      src={source.url}
      poster={source.still ?? undefined}
      aria-label={label}
      autoPlay={!still}
      loop
      muted
      playsInline
      onError={onError}
    />
  );
}

/** The place of an image or video that is not there, or not yet. */
export function MediaBox({ kind, label, waiting = false }: { kind: MediaKind; label: string; waiting?: boolean }) {
  const Icon = MEDIA_ICONS[kind];
  return (
    <span
      className={waiting ? "step-media step-media--waiting" : "step-media step-media--empty"}
      role="img"
      aria-label={label}
      title={label}
    >
      <Icon />
    </span>
  );
}
