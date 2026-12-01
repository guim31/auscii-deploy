"use client";

import Link from "next/link";
import { useState } from "react";
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  CircleCheckIcon,
  ExternalLinkIcon,
  EyeIcon,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { SiteThumbnail, type Thumbnail } from "@/components/sites/site-thumbnail";
import { relativeTime } from "@/lib/format";
import { siteHealth } from "@/lib/site-health";
import { cn } from "@/lib/utils";
import type { SiteStatus } from "@prisma/client";

export type SiteCardData = {
  id: string;
  clientName: string;
  domain: string | null;
  status: SiteStatus;
  thumbnail: Thumbnail;
  previewSrc: string | null;
  lastPublishedAt: string | null;
  ssl: { ok: boolean; expiresAt: string | null } | null;
  domainExpiresAt: string | null;
  domainAutorenew: boolean;
  demo: boolean;
};

export function SiteCard({ site }: { site: SiteCardData }) {
  const [open, setOpen] = useState(false);
  const liveUrl = site.domain ? `https://${site.domain}` : null;
  const [health] = siteHealth(site);

  return (
    <Card className="group gap-0 overflow-hidden py-0 transition-shadow hover:shadow-md">
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={!site.previewSrc}
        className="relative block cursor-zoom-in border-b text-left disabled:cursor-default"
        aria-label={`Voir le site ${site.clientName}`}
      >
        <SiteThumbnail thumbnail={site.thumbnail} title={site.clientName} />
        {site.previewSrc && (
          <span className="bg-foreground/0 group-hover:bg-foreground/25 absolute inset-0 flex items-center justify-center transition-colors">
            <span className="bg-card text-foreground flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium opacity-0 shadow-sm transition-opacity group-hover:opacity-100">
              <EyeIcon className="size-3.5" /> Voir le site
            </span>
          </span>
        )}
      </button>
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div>
          <Link
            href={`/sites/${site.id}`}
            className="font-display text-lg leading-tight font-semibold hover:underline"
          >
            {site.clientName}
          </Link>
          {liveUrl && !site.demo ? (
            <a
              href={liveUrl}
              target="_blank"
              rel="noreferrer"
              className="text-muted-foreground hover:text-foreground flex items-center gap-1 truncate text-sm"
            >
              {site.domain} <ExternalLinkIcon className="size-3" />
            </a>
          ) : (
            <div className="text-muted-foreground truncate text-sm">
              {site.domain ?? "Nom de domaine à choisir"}
            </div>
          )}
        </div>
        {health && (
          <div
            className={cn(
              "flex items-start gap-2 text-sm",
              health.tone === "ok" && "text-success",
              health.tone === "warn" && "text-amber-700",
              health.tone === "danger" && "text-destructive",
            )}
          >
            {health.tone === "ok" ? (
              <CircleCheckIcon className="mt-0.5 size-4 shrink-0" />
            ) : (
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
            )}
            {health.label}
          </div>
        )}
        <div className="mt-auto flex items-center justify-between gap-2 border-t pt-3">
          <span className="text-muted-foreground text-xs">
            {site.lastPublishedAt
              ? `Mis à jour ${relativeTime(site.lastPublishedAt)}`
              : "Pas encore publié"}
          </span>
          <Button size="sm" variant="ghost" asChild>
            <Link href={`/sites/${site.id}`}>
              Gérer <ArrowRightIcon />
            </Link>
          </Button>
        </div>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent wide className="flex h-[90vh] flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 flex-row items-center gap-4 border-b px-6 py-4 pr-14">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <DialogTitle>{site.clientName}</DialogTitle>
              <DialogDescription>
                {site.domain ?? "Aperçu"} · version actuellement en ligne
              </DialogDescription>
            </div>
            {site.previewSrc && (
              <Button size="sm" variant="outline" asChild>
                <a href={site.previewSrc} target="_blank" rel="noreferrer">
                  <ExternalLinkIcon /> Ouvrir en grand
                </a>
              </Button>
            )}
          </DialogHeader>
          {site.previewSrc && (
            <iframe
              src={site.previewSrc}
              title={`Aperçu de ${site.clientName}`}
              className="min-h-0 w-full flex-1 bg-white"
              sandbox="allow-scripts allow-forms allow-popups allow-modals"
              referrerPolicy="no-referrer"
            />
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
