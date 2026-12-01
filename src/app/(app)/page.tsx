import Link from "next/link";
import { PlusIcon, ArrowRightIcon, AlertTriangleIcon } from "lucide-react";
import { requireUser } from "@/server/session";
import { getSettings } from "@/server/settings";
import { listDashboardSites, listDrafts } from "@/server/sites";
import { previewUrl } from "@/server/releases/preview-url";
import { listCandidates } from "@/server/jobs/steps/server";
import { evaluateServer } from "@/server/capacity";
import { seedDemo } from "@/server/demo/seed";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/app/page-header";
import { SiteCard, type SiteCardData } from "@/components/sites/site-card";
import { SiteThumbnail, type Thumbnail } from "@/components/sites/site-thumbnail";
import { ServersBanner } from "@/components/sites/servers-banner";
import { SiteStatusBadge } from "@/components/app/status-badge";
import { DeleteDraftButton } from "@/components/sites/delete-draft-button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { relativeTime } from "@/lib/format";

export const dynamic = "force-dynamic";

/** Where to resume an unfinished site, and what the next step means for the user. */
const NEXT_STEP: Record<string, { step: string; hint: string; action: string }> = {
  draft: { step: "step-1", hint: "Choisir le nom de domaine du site.", action: "Continuer" },
  provisioning: {
    step: "step-2",
    hint: "L'hébergement et le nom de domaine sont en cours de préparation.",
    action: "Suivre",
  },
  error: {
    step: "step-2",
    hint: "La préparation s'est arrêtée sur un problème.",
    action: "Voir le problème",
  },
  ready: { step: "step-3", hint: "Tout est prêt, il reste à déposer le site.", action: "Déposer" },
  preview: {
    step: "step-4",
    hint: "L'aperçu privé est prêt. Vérifiez-le avant de mettre le site en ligne.",
    action: "Valider",
  },
};

function thumbnailFor(site: {
  id: string;
  screenshotPath: string | null;
  liveReleaseId: string | null;
  stagingReleaseId: string | null;
}): Thumbnail {
  if (site.screenshotPath && !site.screenshotPath.endsWith(".svg"))
    return { kind: "image", src: `/api/screenshots/${site.id}` };
  const release = site.liveReleaseId ?? site.stagingReleaseId;
  return release ? { kind: "frame", src: previewUrl(release) } : null;
}

type TodoItem = {
  id: string;
  clientName: string;
  status: "draft" | "provisioning" | "ready" | "preview" | "live" | "error";
  domain: string | null;
  updatedAt: Date;
  thumbnail: Thumbnail;
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ forbidden?: string }>;
}) {
  await requireUser();
  const { forbidden } = await searchParams;
  const settings = await getSettings();
  if (settings.demoMode) await seedDemo();
  const [sites, candidates, drafts] = await Promise.all([
    listDashboardSites(settings.demoMode),
    listCandidates(settings.demoMode),
    listDrafts(settings.demoMode),
  ]);
  const live = sites.filter((s) => s.status === "live");
  const todo: TodoItem[] = [
    ...sites
      .filter((s) => s.status !== "live")
      .map((s) => ({
        id: s.id,
        clientName: s.clientName,
        status: s.status,
        domain: s.domain,
        updatedAt: s.updatedAt,
        thumbnail: thumbnailFor(s),
      })),
    ...drafts.map((d) => ({
      id: d.id,
      clientName: d.clientName,
      status: "draft" as const,
      domain: null,
      updatedAt: d.createdAt,
      thumbnail: null,
    })),
  ];
  const servers = candidates.map((c) => ({
    id: c.id,
    name: c.name,
    status: c.status,
    sitesCount: c.sitesCount,
    verdict: evaluateServer(c, settings.capacity),
  }));

  const cards: SiteCardData[] = live.map((s) => {
    const release = s.liveReleaseId ?? s.stagingReleaseId;
    return {
      id: s.id,
      clientName: s.clientName,
      domain: s.domain,
      status: s.status,
      thumbnail: thumbnailFor(s),
      previewSrc: release ? previewUrl(release) : null,
      lastPublishedAt: s.lastPublishedAt?.toISOString() ?? null,
      ssl: s.sslChecks[0]
        ? { ok: s.sslChecks[0].ok, expiresAt: s.sslChecks[0].expiresAt?.toISOString() ?? null }
        : null,
      domainExpiresAt: s.domainRecord?.expiresAt?.toISOString() ?? null,
      domainAutorenew: s.domainRecord?.autorenew ?? false,
      demo: s.isDemo,
    };
  });

  const summary = [
    `${live.length} en ligne`,
    todo.length ? `${todo.length} en cours` : null,
  ].filter(Boolean);

  return (
    <>
      <PageHeader
        title="Sites clients"
        description={
          sites.length + drafts.length ? summary.join(" · ") : "Aucun site pour le moment"
        }
        actions={
          <Button asChild size="lg">
            <Link href="/deploy/new">
              <PlusIcon /> Mettre en ligne un site
            </Link>
          </Button>
        }
      />

      {forbidden && (
        <Alert variant="warning" className="mb-6">
          <AlertTriangleIcon />
          <AlertTitle>Accès réservé</AlertTitle>
          <AlertDescription>
            Cette page est réservée aux administrateurs de l'agence.
          </AlertDescription>
        </Alert>
      )}

      {todo.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 text-lg font-semibold">À terminer</h2>
          <div className="grid gap-3">
            {todo.map((s) => {
              const next = NEXT_STEP[s.status] ?? NEXT_STEP.draft;
              return (
                <div
                  key={s.id}
                  className="bg-card flex items-center gap-5 rounded-xl border p-3 pr-5 shadow-xs"
                >
                  <SiteThumbnail
                    thumbnail={s.thumbnail}
                    title={s.clientName}
                    className="hidden w-40 shrink-0 rounded-md border sm:block"
                    compact
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display font-semibold">{s.clientName}</span>
                      <SiteStatusBadge status={s.status} />
                    </div>
                    <p className="mt-1 text-sm">{next.hint}</p>
                    <p className="text-muted-foreground mt-0.5 text-xs">
                      {s.status === "draft"
                        ? `commencé ${relativeTime(s.updatedAt)}`
                        : `${s.domain ?? "Nom de domaine à choisir"} · dernière modification ${relativeTime(s.updatedAt)}`}
                    </p>
                  </div>
                  {s.status === "draft" && <DeleteDraftButton siteId={s.id} name={s.clientName} />}
                  <Button asChild>
                    <Link href={`/deploy/${s.id}/${next.step}`}>
                      {next.action} <ArrowRightIcon />
                    </Link>
                  </Button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {cards.length > 0 ? (
        <section>
          <h2 className="mb-3 text-lg font-semibold">En ligne</h2>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {cards.map((site) => (
              <SiteCard key={site.id} site={site} />
            ))}
          </div>
        </section>
      ) : (
        <div className="bg-card rounded-xl border border-dashed p-12 text-center">
          <p className="font-display text-lg font-semibold">Aucun site en ligne pour le moment</p>
          <p className="text-muted-foreground mt-1 text-sm">
            Choisissez un nom de domaine, déposez le site, vérifiez l'aperçu : c'est en ligne.
          </p>
          <Button asChild className="mt-5">
            <Link href="/deploy/new">
              <PlusIcon /> Mettre en ligne un site
            </Link>
          </Button>
        </div>
      )}

      <ServersBanner servers={servers} />
    </>
  );
}
