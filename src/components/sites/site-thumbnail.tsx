import { GlobeIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type Thumbnail = { kind: "image"; src: string } | { kind: "frame"; src: string } | null;

/**
 * Site preview for cards: a real screenshot when one exists, otherwise the
 * release itself rendered at desktop width in a sandboxed, non-interactive iframe.
 */
export function SiteThumbnail({
  thumbnail,
  title,
  compact = false,
  className,
}: {
  thumbnail: Thumbnail;
  title: string;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("bg-muted relative aspect-[16/10] overflow-hidden", className)}>
      {thumbnail?.kind === "image" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={thumbnail.src}
          alt={`Aperçu de ${title}`}
          className="size-full object-cover object-top"
        />
      ) : thumbnail?.kind === "frame" ? (
        <iframe
          src={thumbnail.src}
          title={`Aperçu de ${title}`}
          loading="lazy"
          tabIndex={-1}
          aria-hidden
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          scrolling="no"
          className={cn(
            "pointer-events-none absolute top-0 left-0 origin-top-left border-0 bg-white",
            compact ? "h-[800%] w-[800%] scale-[0.125]" : "h-[400%] w-[400%] scale-25",
          )}
        />
      ) : (
        <div className="text-muted-foreground flex size-full flex-col items-center justify-center gap-2 text-sm">
          <GlobeIcon className="size-6 opacity-50" />
          {!compact && "Aperçu disponible après le dépôt du site"}
        </div>
      )}
    </div>
  );
}
