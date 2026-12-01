"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon, PlusIcon, RefreshCwIcon, ServerIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import {
  orderServerAction,
  refreshMetricsAction,
  retestServerAction,
} from "@/server/actions/settings";
import { DeleteServerDialog } from "./delete-server-dialog";
import { AddServerDialog } from "./add-server-dialog";
import type { CapacityVerdict } from "@/server/capacity";
import type { ServerMetrics } from "@/server/providers/types";
import type { CapacityThresholds } from "@/server/settings";
import { formatBytes } from "@/server/capacity";
import { formatEuro, formatDateTime, relativeTime } from "@/lib/format";

export type ServerRow = {
  id: string;
  name: string;
  status: string;
  lastError: string | null;
  provider: string;
  ip: string | null;
  offer: string;
  zone: string;
  monthlyPrice: number | null;
  sitesCount: number;
  metrics: ServerMetrics | null;
  verdict: CapacityVerdict;
  createdAt: string;
};

const STATUS: Record<
  string,
  { label: string; variant: "success" | "warning" | "destructive" | "outline" | "secondary" }
> = {
  ready: { label: "En service", variant: "success" },
  ordering: { label: "Commandé", variant: "warning" },
  bootstrapping: { label: "En installation", variant: "warning" },
  error: { label: "Problème", variant: "destructive" },
  retiring: { label: "Suppression", variant: "warning" },
  retired: { label: "Retiré", variant: "outline" },
  unreachable: { label: "Ne répond plus", variant: "destructive" },
};

/** Overall fill level of a server, in plain words. */
function Occupancy({ verdict, status }: { verdict: CapacityVerdict; status: string }) {
  if (status !== "ready") return null;
  const tone =
    verdict.level === "full" ? "destructive" : verdict.level === "warn" ? "warning" : "success";
  const label =
    verdict.level === "full"
      ? "Plein : les prochains sites iront sur un autre serveur"
      : verdict.level === "warn"
        ? "Bientôt plein"
        : "Peut accueillir de nouveaux sites";
  return (
    <div className="text-sm">
      <div className="flex justify-between">
        <span>{label}</span>
        <span className="text-muted-foreground">Occupation {verdict.usagePct} %</span>
      </div>
      <Progress value={verdict.usagePct} tone={tone} className="mt-1.5" />
    </div>
  );
}

function Gauge({ label, pct, max }: { label: string; pct: number; max: number }) {
  const tone = pct >= max ? "destructive" : pct >= max * 0.7 ? "warning" : "success";
  return (
    <div className="text-xs">
      <div className="text-muted-foreground flex justify-between">
        <span>{label}</span>
        <span>{Math.round(pct)} %</span>
      </div>
      <Progress value={(pct / max) * 100} tone={tone} className="mt-1 h-1.5" />
    </div>
  );
}

export function ServersTable({
  servers,
  offers,
  defaultOffer,
  isAdmin,
  thresholds,
  bootstrap,
  sshReady,
  demo,
}: {
  bootstrap: string;
  sshReady: boolean;
  demo: boolean;
  servers: ServerRow[];
  offers: { id: string; monthlyPrice: number; vcpus: number; ramGb: number; diskGb: number }[];
  defaultOffer: string;
  isAdmin: boolean;
  thresholds: CapacityThresholds;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [offer, setOffer] = useState(defaultOffer);
  const [pending, startTransition] = useTransition();
  const selected = offers.find((o) => o.id === offer);
  const inService = servers.filter((s) => s.status !== "retired");
  const hostedSites = inService.reduce((n, s) => n + s.sitesCount, 0);
  const monthlyTotal = inService.reduce((n, s) => n + (s.monthlyPrice ?? 0), 0);
  const lastCollected = inService
    .map((s) => s.metrics?.collectedAt)
    .filter((d): d is string => Boolean(d))
    .sort()
    .at(-1);

  function refresh() {
    startTransition(async () => {
      const res = await refreshMetricsAction();
      if (!res.ok) toast.error(res.error);
      else toast.success(`État actualisé pour ${res.count} serveur${res.count > 1 ? "s" : ""}`);
      router.refresh();
    });
  }

  function order() {
    startTransition(async () => {
      const res = await orderServerAction(offer, selected?.monthlyPrice ?? null);
      setOpen(false);
      if (!res.ok) return void toast.error(res.error);
      toast.success("Commande envoyée, le serveur apparaîtra dans quelques instants");
      setTimeout(() => router.refresh(), 2500);
    });
  }

  function retest(id: string, forgetHostKey: boolean) {
    startTransition(async () => {
      const res = await retestServerAction(id, forgetHostKey);
      if (!res.ok) toast.error(res.error);
      else toast.success("Vérification relancée");
      setTimeout(() => router.refresh(), 1500);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <span>
          <strong className="font-semibold">{inService.length}</strong> serveur
          {inService.length > 1 ? "s" : ""} en service
        </span>
        <span>
          <strong className="font-semibold">{hostedSites}</strong> site{hostedSites > 1 ? "s" : ""}{" "}
          hébergé{hostedSites > 1 ? "s" : ""}
        </span>
        <span>
          Coût : <strong className="font-semibold">{formatEuro(monthlyTotal)}</strong> par mois
        </span>
        <button
          type="button"
          onClick={refresh}
          disabled={pending}
          className="text-muted-foreground hover:text-foreground ml-auto flex items-center gap-1.5 text-xs"
          title="L'état est mis à jour automatiquement ; ce bouton force une mise à jour immédiate."
        >
          {pending ? (
            <Loader2Icon className="size-3.5 animate-spin" />
          ) : (
            <RefreshCwIcon className="size-3.5" />
          )}
          Mettre à jour les chiffres
          {lastCollected && <> (dernière mise à jour {relativeTime(lastCollected)})</>}
        </button>
      </div>
      {servers.length === 0 && (
        <p className="text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">
          Aucun serveur. Le premier sera commandé lors de la première mise en ligne, ou dès
          maintenant avec le bouton ci-dessus.
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {servers.map((s) => {
          const m = s.metrics;
          return (
            <Card key={s.id} className="gap-3 py-4" data-testid={`server-card-${s.name}`}>
              <CardContent className="flex flex-col gap-3 px-4">
                <div className="flex items-center gap-2">
                  <ServerIcon className="text-muted-foreground size-4" />
                  <span className="font-medium">{s.name}</span>
                  <Badge variant={STATUS[s.status]?.variant ?? "outline"}>
                    {STATUS[s.status]?.label ?? s.status}
                  </Badge>
                  <span className="text-muted-foreground ml-auto text-xs">
                    {s.sitesCount
                      ? `${s.sitesCount} site${s.sitesCount > 1 ? "s" : ""} hébergé${s.sitesCount > 1 ? "s" : ""}`
                      : "Aucun site"}
                  </span>
                </div>
                <Occupancy verdict={s.verdict} status={s.status} />
                <details className="text-muted-foreground text-xs">
                  <summary className="hover:text-foreground cursor-pointer">
                    Détails techniques
                  </summary>
                  <div className="mt-3 flex flex-col gap-3">
                    <div>
                      {s.ip ?? "Adresse IP en attente"} · offre {s.offer} · {s.zone}
                      {s.monthlyPrice ? ` · ${formatEuro(s.monthlyPrice)}/mois` : ""} · créé le{" "}
                      {formatDateTime(s.createdAt)}
                    </div>
                    {m ? (
                      <>
                        <div className="grid grid-cols-3 gap-3">
                          <Gauge
                            label="Processeur"
                            pct={(m.load15 / Math.max(1, m.vcpus)) * 100}
                            max={thresholds.loadPerVcpuMax * 100}
                          />
                          <Gauge
                            label="Mémoire"
                            pct={m.ramUsedPct}
                            max={thresholds.ramUsedPctMax}
                          />
                          <Gauge
                            label="Espace disque"
                            pct={m.diskUsedPct}
                            max={thresholds.diskUsedPctMax}
                          />
                        </div>
                        <div>
                          {formatBytes(m.diskFreeBytes)} libres · état relevé{" "}
                          {relativeTime(m.collectedAt)}
                        </div>
                      </>
                    ) : (
                      <div>État pas encore relevé</div>
                    )}
                  </div>
                </details>
                <div className="text-muted-foreground flex items-center justify-between text-xs">
                  <span>
                    {(s.status === "error" || s.status === "unreachable") && s.lastError && (
                      <span className="text-destructive">{s.lastError}</span>
                    )}
                  </span>
                  {isAdmin && (s.status === "error" || s.status === "bootstrapping") && (
                    <span className="mr-3 flex gap-2">
                      <button
                        type="button"
                        className="underline"
                        onClick={() => retest(s.id, false)}
                        disabled={pending}
                      >
                        Vérifier à nouveau
                      </button>
                      {s.status === "error" && (
                        <button
                          type="button"
                          className="underline"
                          onClick={() => retest(s.id, true)}
                          disabled={pending}
                          title="À utiliser seulement après une réinstallation complète du serveur"
                        >
                          Le serveur a été réinstallé
                        </button>
                      )}
                    </span>
                  )}
                  {isAdmin &&
                    (s.status === "ready" || s.status === "error" || s.status === "unreachable") &&
                    s.sitesCount === 0 && (
                      <DeleteServerDialog
                        server={{
                          id: s.id,
                          name: s.name,
                          ip: s.ip,
                          offer: s.offer,
                          provider: s.provider,
                          monthlyPrice: s.monthlyPrice,
                        }}
                      />
                    )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {isAdmin && (
        <Card className="mt-4 gap-3 py-5">
          <CardContent className="flex flex-col gap-3 px-5">
            <div className="font-display font-semibold">
              Besoin de place pour de nouveaux sites ?
            </div>
            <p className="text-muted-foreground text-sm">
              Rien à faire en temps normal : quand tous les serveurs sont pleins, un nouveau serveur
              est commandé automatiquement au moment de mettre un site en ligne, après votre
              confirmation. Vous pouvez aussi en commander un à l&apos;avance.
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <Button onClick={() => setOpen(true)}>
                <PlusIcon /> Commander un serveur maintenant
              </Button>
              <span className="text-muted-foreground text-xs">
                Pour l&apos;équipe technique :{" "}
                <AddServerDialog script={bootstrap} sshReady={sshReady} demo={demo} />
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Commander un nouveau serveur</DialogTitle>
            <DialogDescription>
              Le serveur est loué chez Scaleway, puis installé automatiquement. Il est prêt en
              quelques minutes. Il est facturé chaque mois tant qu&apos;il n&apos;est pas supprimé.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="order-offer">Taille du serveur</Label>
            <NativeSelect id="order-offer" value={offer} onChange={(e) => setOffer(e.target.value)}>
              {offers.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.id === defaultOffer ? "Recommandé · " : ""}
                  {o.id} · {o.vcpus} processeur{o.vcpus > 1 ? "s" : ""} · {o.ramGb} Go de mémoire ·{" "}
                  {o.diskGb} Go d&apos;espace · {formatEuro(o.monthlyPrice)}/mois
                </option>
              ))}
            </NativeSelect>
            {offers.length === 0 && (
              <p className="text-destructive text-sm">
                Offres indisponibles : connectez Scaleway dans Paramètres, Services connectés, ou
                activez le mode démo.
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Annuler
            </Button>
            <Button onClick={order} disabled={pending || !selected}>
              Commander{selected ? ` pour ${formatEuro(selected.monthlyPrice)} par mois` : ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
