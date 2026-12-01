import Link from "next/link";
import { FeeInput } from "@/components/finances/fee-input";
import { notFound } from "next/navigation";
import {
  ExternalLinkIcon,
  LockIcon,
  MailIcon,
  ServerIcon,
  UploadIcon,
  ShieldCheckIcon,
  GitBranchIcon,
  WalletIcon,
} from "lucide-react";
import { requireUser } from "@/server/session";
import { matchesCurrentMode } from "@/server/mode";
import { getSiteDetail } from "@/server/sites";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import {
  SiteStatusBadge,
  DeployStatusBadge,
  DEPLOY_KIND_LABEL,
} from "@/components/app/status-badge";
import { RollbackButton } from "@/components/sites/site-actions";
import { DeployConsole, type ConsoleLog } from "@/components/wizard/deploy-console";
import { formatBytes } from "@/server/capacity";
import { formatDate, formatDateTime, daysUntil } from "@/lib/format";
import { prisma } from "@/server/db";
import { cn } from "@/lib/utils";
import type { StepState } from "@/server/jobs/pipeline";
import { getSettings } from "@/server/settings";
import { expectedDnsRecords } from "@/server/deploy/dns";
import { DnsRecordsCard } from "@/components/sites/dns-records-card";
import {
  ResendSubmissionButton,
  RetryMailAliasButton,
} from "@/components/sites/submission-actions";

export const dynamic = "force-dynamic";

export default async function SitePage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ deployment?: string }>;
}) {
  await requireUser();
  const { siteId } = await params;
  const { deployment: focusId } = await searchParams;
  const site = await getSiteDetail(siteId);
  if (!site || !(await matchesCurrentMode(site))) notFound();
  const ssl = site.sslChecks[0];
  const settings = await getSettings();
  const dnsRecords =
    site.domainRecord && !site.domainRecord.dnsConfigured && site.server?.ip && !site.isDemo
      ? expectedDnsRecords(site.domainRecord.fqdn, site.slug, site.server.ip, settings)
      : null;
  const days = daysUntil(ssl?.expiresAt);
  const focus = focusId
    ? await prisma.deployment.findFirst({
        where: { id: focusId, siteId },
        include: { logs: { orderBy: { id: "asc" } } },
      })
    : null;
  const running =
    focus ??
    (await prisma.deployment.findFirst({
      where: { siteId, status: { in: ["queued", "running"] } },
      orderBy: { createdAt: "desc" },
      include: { logs: { orderBy: { id: "asc" } } },
    }));

  return (
    <>
      <PageHeader
        title={site.clientName}
        description={site.domain ?? undefined}
        actions={
          <>
            {site.status === "live" && !site.isDemo && site.domain && (
              <Button variant="outline" asChild>
                <a href={`https://${site.domain}`} target="_blank" rel="noreferrer">
                  <ExternalLinkIcon /> Ouvrir le site
                </a>
              </Button>
            )}
            {site.previewHost && site.stagingReleaseId && !site.isDemo && (
              <Button variant="outline" asChild>
                <a
                  href={`https://${site.previewHost}/__preview/${site.previewToken}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <LockIcon /> Aperçu privé
                </a>
              </Button>
            )}
            <Button asChild>
              <Link href={`/deploy/${site.id}/step-3`}>
                <UploadIcon /> Mettre à jour
              </Link>
            </Button>
          </>
        }
      />

      <div className="mb-6 grid gap-4 md:grid-cols-4">
        <Card className="gap-1 py-4">
          <CardHeader className="px-4">
            <CardDescription>État</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-1.5 px-4">
            <SiteStatusBadge status={site.status} />
            <span className="text-muted-foreground flex items-center gap-1 text-xs">
              <ServerIcon className="size-3" />
              {site.server ? `Hébergé sur ${site.server.name}` : "Serveur pas encore attribué"}
            </span>
          </CardContent>
        </Card>
        <Card className="gap-1 py-4">
          <CardHeader className="px-4">
            <CardDescription className="flex items-center gap-1">
              <WalletIcon className="size-3.5" /> Abonnement du client
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-1.5 px-4 text-sm">
            <FeeInput siteId={site.id} fee={site.monthlyFee} />
            <Link href="/finances" className="text-muted-foreground text-xs hover:underline">
              Voir les finances
            </Link>
          </CardContent>
        </Card>
        <Card className="gap-1 py-4">
          <CardHeader className="px-4">
            <CardDescription className="flex items-center gap-1">
              <ShieldCheckIcon className="size-3.5" /> Connexion sécurisée
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 text-sm">
            {ssl?.ok ? (
              <>
                <div className="font-medium">Sécurisé</div>
                <div
                  className={`text-xs ${days !== null && days < 14 ? "text-destructive" : "text-muted-foreground"}`}
                >
                  {days !== null && days < 14
                    ? `expire le ${formatDate(ssl.expiresAt)}, renouvellement à vérifier`
                    : `renouvelé automatiquement jusqu'au ${formatDate(ssl.expiresAt)}`}
                </div>
              </>
            ) : (
              <span className="text-muted-foreground">
                {ssl ? "Problème détecté, voir les détails techniques" : "Pas encore vérifiée"}
              </span>
            )}
          </CardContent>
        </Card>
        <Card className="gap-1 py-4">
          <CardHeader className="px-4">
            <CardDescription className="flex items-center gap-1">
              <GitBranchIcon className="size-3.5" /> Sauvegarde
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 text-sm">
            {site.gitRepo ? (
              <>
                <div className="font-medium">Sur GitHub</div>
                {!site.isDemo && (
                  <a
                    href={`https://github.com/${site.gitRepo}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-muted-foreground text-xs hover:underline"
                  >
                    Voir sur GitHub
                  </a>
                )}
              </>
            ) : (
              <span className="text-muted-foreground">Dans l'outil uniquement</span>
            )}
          </CardContent>
        </Card>
      </div>

      {(site.server || ssl || site.gitRepo) && (
        <details className="text-muted-foreground mb-6 text-sm">
          <summary className="cursor-pointer">Détails techniques</summary>
          <ul className="mt-2 flex flex-col gap-1 text-xs">
            {site.server && (
              <li>
                Serveur : {site.server.name} · IP {site.server.ip ?? "inconnue"} · offre{" "}
                {site.server.offer}
              </li>
            )}
            {ssl?.ok && (
              <li>
                Certificat HTTPS : {ssl.issuer ?? "émetteur inconnu"}, expire le{" "}
                {formatDate(ssl.expiresAt)}
              </li>
            )}
            {ssl && !ssl.ok && <li>Certificat HTTPS : {ssl.error ?? "indisponible"}</li>}
            {site.gitRepo && <li>Dépôt GitHub : {site.gitRepo} (branches staging → production)</li>}
            {site.releases
              .filter((r) => r.gitTag)
              .map((r) => (
                <li key={r.id}>
                  Version {r.version} : tag {r.gitTag}
                </li>
              ))}
          </ul>
        </details>
      )}

      {dnsRecords && (
        <div className="mb-6">
          <DnsRecordsCard records={dnsRecords} />
        </div>
      )}

      {running && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              {DEPLOY_KIND_LABEL[running.kind]} <DeployStatusBadge status={running.status} />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <DeployConsole
              deploymentId={running.id}
              compact
              initialState={{
                status: running.status,
                steps: running.steps as StepState[],
                error: running.error,
              }}
              initialLogs={running.logs.map((l): ConsoleLog => ({
                id: l.id,
                ts: l.ts.toISOString(),
                level: l.level,
                step: l.step,
                message: l.message,
              }))}
            />
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Versions</CardTitle>
              <CardDescription>
                Chaque dossier du site (.zip) déposé crée une nouvelle version. Vous pouvez remettre
                en ligne une version précédente en un clic.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Version</TableHead>
                    <TableHead>Reçue</TableHead>
                    <TableHead>Taille</TableHead>
                    <TableHead>État</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {site.releases.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-medium">v{r.version}</TableCell>
                      <TableCell className="whitespace-nowrap">{formatDate(r.createdAt)}</TableCell>
                      <TableCell className="text-muted-foreground whitespace-nowrap">
                        {formatBytes(r.sizeBytes)} · {r.fileCount} fichiers
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-1">
                          {site.liveReleaseId === r.id && <Badge variant="success">En ligne</Badge>}
                          {site.stagingReleaseId === r.id && (
                            <Badge variant="warning">Aperçu privé</Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        {site.liveReleaseId && site.liveReleaseId !== r.id && r.gitTag && (
                          <RollbackButton
                            siteId={site.id}
                            releaseId={r.id}
                            version={r.version}
                            disabled={Boolean(
                              running &&
                              running.status !== "succeeded" &&
                              running.status !== "failed",
                            )}
                          />
                        )}
                        {site.stagingReleaseId !== r.id &&
                          site.liveReleaseId !== r.id &&
                          !r.gitTag &&
                          (r.analysis as { ok?: boolean } | null)?.ok && (
                            <Button size="sm" variant="ghost" asChild>
                              <Link href={`/deploy/${site.id}/step-4?release=${r.id}`}>
                                Mettre en ligne
                              </Link>
                            </Button>
                          )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {site.releases.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={5} className="text-muted-foreground text-center">
                        Aucune version pour l'instant.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Historique des mises en ligne</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Opération</TableHead>
                    <TableHead>Version</TableHead>
                    <TableHead>Résultat</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {site.deployments.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell>
                        <Link
                          href={`/sites/${site.id}?deployment=${d.id}`}
                          className="hover:underline"
                        >
                          {formatDateTime(d.createdAt)}
                        </Link>
                      </TableCell>
                      <TableCell>{DEPLOY_KIND_LABEL[d.kind]}</TableCell>
                      <TableCell>{d.release ? `v${d.release.version}` : "—"}</TableCell>
                      <TableCell>
                        <DeployStatusBadge status={d.status} />
                        {d.error && (
                          <div
                            className="text-destructive mt-1 max-w-xs truncate text-xs"
                            title={d.error}
                          >
                            {d.error}
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>

        <Card className="self-start">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <MailIcon className="size-4" /> Messages reçus
            </CardTitle>
            <CardDescription>
              {site.formsEmail
                ? `Envoyés par email à ${site.formsEmail}`
                : "Aucune adresse email de réception. Les messages restent consultables ici."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {site.domainRecord?.mailAlias && (
              <div
                className={cn(
                  "rounded-lg border p-3 text-sm",
                  site.domainRecord.mailAliasStatus === "failed" &&
                    "border-destructive/30 bg-destructive/5",
                )}
                data-testid="mail-alias"
              >
                <div className="font-medium">
                  {site.domainRecord.mailAlias}@{site.domainRecord.fqdn}
                </div>
                <p className="text-muted-foreground text-xs">
                  {site.domainRecord.mailAliasStatus === "active"
                    ? `Adresse active : tout ce qui y arrive est renvoyé vers ${site.domainRecord.mailAliasTo}.`
                    : site.domainRecord.mailAliasStatus === "failed"
                      ? `Pas encore créée : ${site.domainRecord.mailAliasError ?? "erreur inconnue"}`
                      : "Sera créée pendant la préparation du site."}
                </p>
                {site.domainRecord.mailAliasStatus === "failed" && (
                  <div className="mt-2 flex justify-end">
                    <RetryMailAliasButton siteId={site.id} />
                  </div>
                )}
              </div>
            )}
            {site.submissions.length === 0 && (
              <p className="text-muted-foreground text-sm">Aucun message pour l'instant.</p>
            )}
            {site.submissions.map((s) => {
              const p = s.payload as Record<string, string>;
              return (
                <div key={s.id} className="rounded-lg border p-3 text-sm">
                  <div className="text-muted-foreground mb-1 flex items-center justify-between text-xs">
                    <span>
                      {p.nom ?? p.name ?? p.email ?? "Anonyme"}
                      {p.email && p.nom ? ` · ${p.email}` : ""}
                    </span>
                    <span className="flex items-center gap-2">
                      {s.env === "preview" && <Badge variant="outline">aperçu privé</Badge>}
                      {!s.emailedAt && (
                        <Badge variant="destructive" data-testid="submission-unsent">
                          non envoyé
                        </Badge>
                      )}
                      {formatDateTime(s.createdAt)}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap">
                    {p.message ?? p.msg ?? Object.values(p).join(" · ")}
                  </p>
                  {!s.emailedAt && (
                    <div className="mt-2 flex justify-end">
                      <ResendSubmissionButton submissionId={s.id} />
                    </div>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
