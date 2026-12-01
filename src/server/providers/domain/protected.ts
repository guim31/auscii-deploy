/**
 * Domains the tool must never buy nor write to (DNS records, email
 * redirections): auscii.com carries the agency's own email. Checked by the
 * registrar adapter itself, whatever the caller.
 */
export const DEFAULT_PROTECTED_DOMAINS = ["auscii.com"];

function clean(name: string): string {
  return name.trim().toLowerCase().replace(/\.$/, "");
}

/** The protected domain covering `fqdn` (itself or a parent), or null. */
export function protectedDomainOf(fqdn: string, protectedDomains: string[]): string | null {
  const name = clean(fqdn);
  for (const raw of protectedDomains) {
    const p = clean(raw);
    if (p && (name === p || name.endsWith(`.${p}`))) return p;
  }
  return null;
}

export class ProtectedDomainError extends Error {
  constructor(
    public readonly fqdn: string,
    public readonly protectedDomain: string,
  ) {
    super(
      `${fqdn} relève du domaine protégé ${protectedDomain} (Paramètres > Agence) : l'outil n'y achète rien et n'y écrit jamais.`,
    );
    this.name = "ProtectedDomainError";
  }
}

export function assertNotProtected(fqdn: string, protectedDomains: string[]): void {
  const p = protectedDomainOf(fqdn, protectedDomains);
  if (p) throw new ProtectedDomainError(fqdn, p);
}
