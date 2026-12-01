import { prisma } from "./db";
import { env } from "./env";
import { DEFAULT_PROTECTED_DOMAINS, protectedDomainOf } from "./providers/domain/protected";

export type CapacityThresholds = {
  diskUsedPctMax: number;
  ramUsedPctMax: number;
  loadPerVcpuMax: number;
  sitesHardCap: number;
  warnPct: number;
  reserveBytes: number;
};

export type Settings = {
  demoMode: boolean;
  techDomain: string;
  /**
   * Registrable domain of the preproductions, e.g. auscii-preview.fr. Empty:
   * the tech domain is used. A separate domain is strongly recommended: the
   * client sites' JavaScript then never runs on the same site as the tool.
   */
  previewDomain: string;
  previewSubdomain: string;
  defaultOffer: string;
  defaultZone: string;
  agencyName: string;
  /** Recipient of the agency alerts (domain expiry, HTTPS failures, failed deployments). */
  alertEmail: string;
  /**
   * Domains the tool never buys nor writes to (DNS, email redirections), nor
   * accepts for a site: auscii.com carries the agency's own email.
   */
  protectedDomains: string[];
  /** Public half of the pilot's SSH key, shown in the UI and embedded in the bootstrap script. */
  sshPublicKey: string;
  /**
   * The agency as domain owner. At OVH the holder of a purchased domain is the
   * agency's OVH account itself (legal details and SIREN set in the OVH
   * customer area); `email` is also the ACME contact of the servers. Stored
   * under the key `domainContact`; `gandiContact`, written by older versions,
   * is read as a fallback.
   */
  domainContact: {
    email: string;
    orgName: string;
    givenName: string;
    familyName: string;
    phone: string;
    street: string;
    zip: string;
    city: string;
    country: string;
    /** SIREN of the agency, required by AFNIC for a company owning .fr domains. */
    siren: string;
  };
  capacity: CapacityThresholds;
};

export const DEFAULT_SETTINGS: Settings = {
  demoMode: true,
  techDomain: "auscii.fr",
  previewDomain: "",
  previewSubdomain: "preview",
  defaultOffer: "DEV1-S",
  defaultZone: "fr-par-1",
  agencyName: "AUSCII",
  alertEmail: "",
  sshPublicKey: "",
  protectedDomains: ["auscii.com"],
  domainContact: {
    email: "",
    orgName: "",
    givenName: "",
    familyName: "",
    phone: "",
    street: "",
    zip: "",
    city: "",
    country: "FR",
    siren: "",
  },
  capacity: {
    diskUsedPctMax: 80,
    ramUsedPctMax: 80,
    loadPerVcpuMax: 0.8,
    sitesHardCap: 100,
    warnPct: 70,
    reserveBytes: 2 * 1024 ** 3,
  },
};

type Key = keyof Settings;

/** Keys renamed since they were first stored: the old one is read when the new one is absent. */
const LEGACY_KEYS: Partial<Record<Key, string>> = { domainContact: "gandiContact" };

export async function getSetting<K extends Key>(key: K): Promise<Settings[K]> {
  const row =
    (await prisma.appSetting.findUnique({ where: { key } })) ??
    (LEGACY_KEYS[key]
      ? await prisma.appSetting.findUnique({ where: { key: LEGACY_KEYS[key] } })
      : null);
  if (!row) return DEFAULT_SETTINGS[key];
  return withDefaults(key, row.value) as Settings[K];
}

/** Fills the fields missing from a stored object setting (added after it was saved). */
function withDefaults(key: Key, value: unknown): unknown {
  const def = DEFAULT_SETTINGS[key];
  if (def && typeof def === "object" && value && typeof value === "object" && !Array.isArray(value))
    return { ...def, ...value };
  return value;
}

export async function getSettings(): Promise<Settings> {
  const rows = await prisma.appSetting.findMany();
  const out: Settings = structuredClone(DEFAULT_SETTINGS);
  const present = new Set(rows.map((r) => r.key));
  for (const row of rows) {
    if (row.key in out) (out as Record<string, unknown>)[row.key] = row.value;
  }
  for (const [key, legacy] of Object.entries(LEGACY_KEYS) as [Key, string][]) {
    const old = rows.find((r) => r.key === legacy);
    if (!present.has(key) && old) (out as Record<string, unknown>)[key] = old.value;
  }
  out.domainContact = withDefaults("domainContact", out.domainContact) as Settings["domainContact"];
  if (env().DEMO_MODE) out.demoMode = true;
  return out;
}

export async function setSetting<K extends Key>(key: K, value: Settings[K]): Promise<void> {
  await prisma.appSetting.upsert({
    where: { key },
    create: { key, value: value as object },
    update: { value: value as object },
  });
}

/** Demo mode is forced on by DEMO_MODE=true, otherwise toggled from the UI. */
export async function isDemoMode(): Promise<boolean> {
  if (env().DEMO_MODE) return true;
  return getSetting("demoMode");
}

type PreviewSettings = Pick<Settings, "techDomain" | "previewSubdomain"> &
  Partial<Pick<Settings, "previewDomain">>;

/** DNS zone holding the preproduction records: the preview domain, or the tech domain. */
export function previewZone(settings: PreviewSettings): string {
  return settings.previewDomain?.trim() || settings.techDomain;
}

export function previewHostFor(slug: string, settings: PreviewSettings) {
  return `${slug}.${settings.previewSubdomain}.${previewZone(settings)}`;
}

/** Domains a client site may never use: they carry the tool and the preproductions. */
export function reservedDomains(settings: PreviewSettings): string[] {
  return [...new Set([settings.techDomain, previewZone(settings)].map((d) => d.toLowerCase()))];
}

/** The protected domain (setting) covering `fqdn`, or null. */
export function protectedDomainFor(
  fqdn: string,
  settings: Pick<Settings, "protectedDomains">,
): string | null {
  return protectedDomainOf(fqdn, settings.protectedDomains ?? DEFAULT_PROTECTED_DOMAINS);
}

export function isReservedDomain(fqdn: string, settings: PreviewSettings): boolean {
  const name = fqdn.toLowerCase();
  return reservedDomains(settings).some((d) => name === d || name.endsWith(`.${d}`));
}
