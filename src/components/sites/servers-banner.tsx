import Link from "next/link";
import { ServerIcon, AlertTriangleIcon, CircleCheckIcon, ArrowRightIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CapacityVerdict } from "@/server/capacity";

export type ServerSummary = {
  id: string;
  name: string;
  status: string;
  sitesCount: number;
  verdict: CapacityVerdict;
};

/** One-line hosting summary for the dashboard; details live on /servers. */
export function ServersBanner({ servers }: { servers: ServerSummary[] }) {
  const down = servers.filter((s) => s.status === "error" || s.status === "unreachable").length;
  const full = servers.filter((s) => s.verdict.level === "full").length;
  const warn = servers.filter((s) => s.verdict.level === "warn").length;
  const tone = down || full ? "danger" : warn ? "warn" : "ok";
  const message =
    servers.length === 0
      ? "Aucun serveur pour l'instant. Le premier sera préparé automatiquement lors de la première mise en ligne."
      : down
        ? `${down} serveur${down > 1 ? "s ne répondent" : " ne répond"} plus correctement : voir les serveurs.`
        : full
          ? `${full} serveur${full > 1 ? "s" : ""} plein${full > 1 ? "s" : ""}. Le prochain site ira sur un nouveau serveur.`
          : warn
            ? `${warn} serveur${warn > 1 ? "s" : ""} bientôt plein${warn > 1 ? "s" : ""}.`
            : `${servers.length} serveur${servers.length > 1 ? "s" : ""}, tout fonctionne normalement.`;

  return (
    <Link
      href="/servers"
      className="bg-card hover:border-brand/60 mt-10 flex items-center gap-3 rounded-lg border px-4 py-3 text-sm transition-colors"
    >
      <ServerIcon className="text-muted-foreground size-4 shrink-0" />
      <span className="font-medium">Hébergement</span>
      <span
        className={cn(
          "flex items-center gap-1.5",
          tone === "ok" && "text-muted-foreground",
          tone === "warn" && "text-amber-700",
          tone === "danger" && "text-destructive",
        )}
      >
        {tone === "ok" && servers.length > 0 ? (
          <CircleCheckIcon className="text-success size-4" />
        ) : tone !== "ok" ? (
          <AlertTriangleIcon className="size-4" />
        ) : null}
        {message}
      </span>
      <span className="text-muted-foreground ml-auto flex items-center gap-1 text-xs">
        Voir les serveurs <ArrowRightIcon className="size-3" />
      </span>
    </Link>
  );
}
