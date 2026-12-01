import Link from "next/link";
import { AlertTriangleIcon, CircleCheckIcon, ServerIcon, GlobeIcon } from "lucide-react";
import { requireUser } from "@/server/session";
import { getSettings } from "@/server/settings";
import { prisma } from "@/server/db";
import { seedDemo } from "@/server/demo/seed";
import { PageHeader } from "@/components/app/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SiteStatusBadge } from "@/components/app/status-badge";
import { FeeInput } from "@/components/finances/fee-input";
import { ExpensesCard } from "@/components/finances/expenses-card";
import { Simulator } from "@/components/finances/simulator";
import { computeFinances } from "@/lib/finances";
import { formatEuro } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { SiteStatus } from "@prisma/client";

export const dynamic = "force-dynamic";
export const metadata = { title: "Finances" };

export default async function FinancesPage() {
  await requireUser();
  const settings = await getSettings();
  if (settings.demoMode) await seedDemo();
  const demo = settings.demoMode;
  const [sites, servers, expenses] = await Promise.all([
    prisma.site.findMany({
      where: { isDemo: demo },
      include: { domainRecord: true },
      orderBy: { clientName: "asc" },
    }),
    prisma.server.findMany({ where: { isDemo: demo }, orderBy: { createdAt: "asc" } }),
    prisma.expense.findMany({ where: { isDemo: demo }, orderBy: { createdAt: "asc" } }),
  ]);

  const f = computeFinances({
    sites: sites.map((s) => ({
      id: s.id,
      clientName: s.clientName,
      domain: s.domain,
      status: s.status,
      serverId: s.serverId,
      monthlyFee: s.monthlyFee,
      domainYearly: s.domainRecord && !s.domainRecord.owned ? (s.domainRecord.price ?? null) : null,
    })),
    servers: servers.map((s) => ({
      id: s.id,
      name: s.name,
      status: s.status,
      monthlyPrice: s.monthlyPrice,
    })),
    expenses: expenses.map((e) => ({
      id: e.id,
      label: e.label,
      amount: e.amount,
      period: e.period,
    })),
  });

  const activeServers = servers.filter((s) => s.status !== "retired");
  const paidDomains = f.sites.filter((s) => s.domainMonthly > 0);
  const domainPerSite = paidDomains.length ? f.costs.domains / paidDomains.length : 12.5 / 12;
  const ok = f.balance >= 0;
  const parts = [
    { label: "Serveurs", value: f.costs.servers, className: "bg-foreground" },
    { label: "Noms de domaine", value: f.costs.domains, className: "bg-brand" },
    { label: "Abonnements", value: f.costs.expenses, className: "bg-muted-foreground/50" },
  ];

  return (
    <>
      <PageHeader
        title="Finances"
        description="Ce que coûte l'hébergement des sites et ce qu'il rapporte, par mois et hors taxes."
      />

      <div
        className={cn(
          "mb-6 flex items-start gap-3 rounded-xl border p-5",
          ok ? "border-success/30 bg-success/5" : "border-destructive/30 bg-destructive/5",
        )}
      >
        {ok ? (
          <CircleCheckIcon className="text-success mt-0.5 size-6 shrink-0" />
        ) : (
          <AlertTriangleIcon className="text-destructive mt-0.5 size-6 shrink-0" />
        )}
        <div>
          <p className="font-display text-xl font-semibold">
            {ok
              ? `L'activité est rentable : ${formatEuro(f.balance)} de bénéfice par mois`
              : `Il manque ${formatEuro(-f.balance)} par mois pour couvrir les coûts`}
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            {f.averageFee && f.breakEvenSites !== null
              ? `Avec un abonnement moyen de ${formatEuro(f.averageFee)}, il faut ${f.breakEvenSites} site${f.breakEvenSites > 1 ? "s" : ""} payant${f.breakEvenSites > 1 ? "s" : ""} pour être à l'équilibre ; vous en avez ${f.sites.length - f.missingFees}.`
              : "Saisissez le tarif de chaque site ci-dessous pour connaître le seuil de rentabilité."}
          </p>
          {f.missingFees > 0 && (
            <p className="mt-2 text-sm font-medium text-amber-700">
              {f.missingFees} site{f.missingFees > 1 ? "s n'ont" : " n'a"} pas encore de tarif : le
              bénéfice réel est sans doute plus élevé.
            </p>
          )}
        </div>
      </div>

      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        <Card className="gap-1 py-4">
          <CardContent className="px-5">
            <div className="text-muted-foreground text-sm">Recettes</div>
            <div className="font-display text-2xl font-semibold">{formatEuro(f.revenue)}</div>
            <div className="text-muted-foreground text-xs">abonnements des clients, par mois</div>
          </CardContent>
        </Card>
        <Card className="gap-1 py-4">
          <CardContent className="px-5">
            <div className="text-muted-foreground text-sm">Coûts</div>
            <div className="font-display text-2xl font-semibold">{formatEuro(f.costs.total)}</div>
            {f.costs.total > 0 && (
              <div className="mt-2 flex h-2 overflow-hidden rounded-full" aria-hidden>
                {parts.map((p) => (
                  <div
                    key={p.label}
                    className={p.className}
                    style={{ width: `${(p.value / f.costs.total) * 100}%` }}
                  />
                ))}
              </div>
            )}
            <div className="text-muted-foreground mt-1.5 flex flex-wrap gap-x-3 text-xs">
              {parts.map((p) => (
                <span key={p.label} className="flex items-center gap-1">
                  <span className={cn("size-2 rounded-full", p.className)} />
                  {p.label} {formatEuro(p.value)}
                </span>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card className="gap-1 py-4">
          <CardContent className="px-5">
            <div className="text-muted-foreground text-sm">Solde</div>
            <div
              className={cn(
                "font-display text-2xl font-semibold",
                ok ? "text-success" : "text-destructive",
              )}
            >
              {ok ? "+" : "−"}
              {formatEuro(Math.abs(f.balance))}
            </div>
            <div className="text-muted-foreground text-xs">
              par mois, soit {formatEuro(f.balance * 12)} sur un an
            </div>
          </CardContent>
        </Card>
      </div>

      <section className="mb-8">
        <h2 className="mb-1 text-lg font-semibold">Par site</h2>
        <p className="text-muted-foreground mb-3 text-sm">
          Saisissez l&apos;abonnement que paie chaque client. Le coût d&apos;un site regroupe sa
          part du serveur, son nom de domaine et sa part des abonnements.
        </p>
        <Card className="py-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-muted-foreground border-b text-left text-xs">
                <tr>
                  <th className="px-5 py-3 font-medium">Client</th>
                  <th className="px-3 py-3 text-right font-medium">Abonnement</th>
                  <th className="px-3 py-3 text-right font-medium">Coût</th>
                  <th className="px-5 py-3 text-right font-medium">Marge</th>
                </tr>
              </thead>
              <tbody>
                {f.sites.length === 0 && (
                  <tr>
                    <td colSpan={4} className="text-muted-foreground px-5 py-6 text-center">
                      Aucun site hébergé pour le moment.
                    </td>
                  </tr>
                )}
                {f.sites.map((s) => (
                  <tr key={s.id} className="border-b last:border-0">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2">
                        <Link href={`/sites/${s.id}`} className="font-medium hover:underline">
                          {s.clientName}
                        </Link>
                        {s.status !== "live" && <SiteStatusBadge status={s.status as SiteStatus} />}
                      </div>
                      <div className="text-muted-foreground text-xs">{s.domain}</div>
                    </td>
                    <td className="px-3 py-3">
                      <FeeInput siteId={s.id} fee={s.monthlyFee} className="justify-end" />
                    </td>
                    <td
                      className="text-muted-foreground px-3 py-3 text-right"
                      title={`Serveur ${formatEuro(s.serverShare)} · nom de domaine ${formatEuro(s.domainMonthly)} · abonnements ${formatEuro(s.expensesShare)}`}
                    >
                      {formatEuro(s.cost)}
                    </td>
                    <td
                      className={cn(
                        "px-5 py-3 text-right font-medium",
                        s.margin === null
                          ? "text-muted-foreground"
                          : s.margin >= 0
                            ? "text-success"
                            : "text-destructive",
                      )}
                    >
                      {s.margin === null
                        ? "—"
                        : `${s.margin >= 0 ? "+" : "−"}${formatEuro(Math.abs(s.margin))}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Comptés automatiquement</CardTitle>
              <CardDescription>
                Les prix des serveurs et des noms de domaine viennent des commandes passées par
                l&apos;outil.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              {activeServers.map((s) => (
                <div key={s.id} className="flex items-center gap-2 border-b py-2 last:border-0">
                  <ServerIcon className="text-muted-foreground size-4" />
                  <span className="flex-1">Serveur {s.name}</span>
                  <span>
                    {s.monthlyPrice === null
                      ? "prix inconnu"
                      : `${formatEuro(s.monthlyPrice)} / mois`}
                  </span>
                </div>
              ))}
              <div className="flex items-center gap-2 py-2">
                <GlobeIcon className="text-muted-foreground size-4" />
                <span className="flex-1">
                  {paidDomains.length} nom{paidDomains.length > 1 ? "s" : ""} de domaine payé
                  {paidDomains.length > 1 ? "s" : ""} par l&apos;agence
                </span>
                <span>{formatEuro(f.costs.domains)} / mois</span>
              </div>
            </CardContent>
          </Card>
          <ExpensesCard
            expenses={expenses.map((e) => ({
              id: e.id,
              label: e.label,
              amount: e.amount,
              period: e.period,
              note: e.note,
            }))}
          />
        </div>
        <Simulator
          fixedCosts={f.costs.servers + f.costs.expenses}
          domainPerSite={Math.round(domainPerSite * 100) / 100}
          defaultPrice={f.averageFee ?? 29}
          defaultSites={Math.max(f.sites.length, 1)}
        />
      </section>
    </>
  );
}
