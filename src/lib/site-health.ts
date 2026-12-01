import { daysUntil, formatDate } from "./format";

export type SiteHealthInput = {
  status: string;
  ssl: { ok: boolean; expiresAt: string | null } | null;
  domainExpiresAt: string | null;
  domainAutorenew: boolean;
};

export type SiteHealth = { tone: "ok" | "warn" | "danger"; label: string };

/** Plain-language health of a published site, worst problem first. */
export function siteHealth(site: SiteHealthInput): SiteHealth[] {
  const issues: SiteHealth[] = [];
  if (site.status !== "live") return issues;

  const sslDays = daysUntil(site.ssl?.expiresAt);
  if (!site.ssl) {
    issues.push({ tone: "warn", label: "Connexion sécurisée en cours d'activation" });
  } else if (!site.ssl.ok) {
    issues.push({
      tone: "danger",
      label: "Connexion sécurisée en panne, le cadenas n'apparaît plus",
    });
  } else if (sslDays !== null && sslDays < 14) {
    issues.push({
      tone: "danger",
      label:
        sslDays < 0
          ? "Connexion sécurisée expirée, le renouvellement automatique a échoué"
          : `Connexion sécurisée à renouveler avant le ${formatDate(site.ssl.expiresAt)}`,
    });
  }

  const domainDays = daysUntil(site.domainExpiresAt);
  if (domainDays !== null && domainDays < 30 && !site.domainAutorenew) {
    issues.push({
      tone: domainDays < 7 ? "danger" : "warn",
      label: `Nom de domaine à renouveler avant le ${formatDate(site.domainExpiresAt)}`,
    });
  }

  if (issues.length === 0) issues.push({ tone: "ok", label: "En ligne et sécurisé" });
  return issues.sort((a, b) => rank(b.tone) - rank(a.tone));
}

function rank(tone: SiteHealth["tone"]): number {
  return tone === "danger" ? 2 : tone === "warn" ? 1 : 0;
}
