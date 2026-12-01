import type {
  DomainAvailability,
  DomainContact,
  DomainOrder,
  DomainProvider,
  DnsRecord,
  DnsRecordType,
  OwnedDomain,
} from "../types";
import { hashInt, sleep } from "../mock-utils";
import { OVH_MX } from "./ovh";

const PRICES: Record<string, number> = {
  fr: 12.5,
  com: 14.9,
  eu: 9.9,
  net: 15.9,
  org: 13.9,
  site: 8.9,
  io: 39,
};
const TAKEN = ["google", "auscii", "leboncoin", "orange", "sncf", "amazon", "apple", "test"];

const orders = new Map<string, { fqdn: string; createdAt: number }>();
const owned = new Set<string>(["auscii.fr"]);
const zones = new Map<string, DnsRecord[]>();
const forwards = new Map<string, string>();

function splitFqdn(fqdn: string): { label: string; tld: string } {
  const parts = fqdn.toLowerCase().split(".");
  const tld = parts.pop() ?? "";
  return { label: parts.join("."), tld };
}

function isValidName(fqdn: string): boolean {
  const { label, tld } = splitFqdn(fqdn);
  return Boolean(label && tld);
}

export class MockDomainProvider implements DomainProvider {
  readonly name = "mock-registrar";
  readonly mailServers = OVH_MX;

  async check(fqdn: string): Promise<DomainAvailability> {
    await sleep(600 + hashInt(fqdn, 400));
    const { label, tld } = splitFqdn(fqdn);
    if (!label || !tld) return { fqdn, available: false, reason: "Nom de domaine invalide" };
    if (owned.has(fqdn.toLowerCase()))
      return { fqdn, available: false, reason: "Déjà dans votre compte OVH" };
    const price = PRICES[tld];
    if (!price) return { fqdn, available: false, reason: `Extension .${tld} non prise en charge` };
    const taken = TAKEN.some((t) => label === t) || label.length < 3 || hashInt(fqdn, 10) === 0;
    if (taken) return { fqdn, available: false, reason: "Déjà enregistré" };
    return { fqdn, available: true, price, currency: "EUR" };
  }

  async suggest(base: string): Promise<DomainAvailability[]> {
    const { label } = splitFqdn(base.includes(".") ? base : `${base}.fr`);
    const tlds = ["fr", "com", "eu", "net"];
    return Promise.all(tlds.map((tld) => this.check(`${label}.${tld}`)));
  }

  async register(
    fqdn: string,
    contact: DomainContact,
    opts?: { expectedPrice?: number; currency?: string },
  ): Promise<DomainOrder> {
    await sleep(1200);
    // The demo never depends on settings: any contact, even empty, is accepted.
    void contact;
    const { tld } = splitFqdn(fqdn);
    const price = PRICES[tld];
    if (opts?.expectedPrice !== undefined && price !== undefined && price > opts.expectedPrice)
      throw new Error(`Le prix a changé : ${price} € au lieu de ${opts.expectedPrice} € confirmés`);
    const orderId = `mock-order-${hashInt(fqdn, 100000)}`;
    orders.set(orderId, { fqdn, createdAt: Date.now() });
    return { orderId, status: "pending", message: "Commande enregistrée chez OVH" };
  }

  async getOrder(orderId: string): Promise<DomainOrder> {
    await sleep(800);
    const order = orders.get(orderId);
    if (!order) return { orderId, status: "failed", message: "Commande introuvable" };
    // Registered a couple of seconds after creation, instant in tests.
    const elapsed = Date.now() - order.createdAt;
    if (elapsed < 2000 && process.env.NODE_ENV !== "test") return { orderId, status: "pending" };
    owned.add(order.fqdn.toLowerCase());
    const expiresAt = new Date();
    expiresAt.setFullYear(expiresAt.getFullYear() + 1);
    return { orderId, status: "registered", expiresAt };
  }

  async getDomain(fqdn: string): Promise<OwnedDomain | null> {
    await sleep(300);
    const name = fqdn.toLowerCase();
    // The demo trusts the manager: a domain declared as already owned is in the account.
    if (!isValidName(name)) return null;
    const expiresAt = new Date();
    expiresAt.setFullYear(expiresAt.getFullYear() + 1);
    return { fqdn: name, status: "active", expiresAt, usesProviderDns: true, autorenew: true };
  }

  async listOwned(): Promise<string[]> {
    await sleep(300);
    return [...owned];
  }

  async setRecords(zone: string, records: DnsRecord[]): Promise<void> {
    await sleep(900);
    const current = zones.get(zone) ?? [];
    const next = current.filter(
      (r) => !records.some((n) => n.name === r.name && n.type === r.type),
    );
    zones.set(zone, [...next, ...records]);
  }

  async deleteRecords(
    zone: string,
    name: string,
    types: DnsRecordType[],
  ): Promise<DnsRecordType[]> {
    await sleep(300);
    const current = zones.get(zone) ?? [];
    const removed = current.filter((r) => r.name === name && types.includes(r.type));
    zones.set(
      zone,
      current.filter((r) => !removed.includes(r)),
    );
    return removed.map((r) => r.type);
  }

  async setMailForward(fqdn: string, local: string, destination: string): Promise<void> {
    await sleep(700);
    forwards.set(`${local}@${fqdn}`.toLowerCase(), destination);
  }

  /** Test helper. */
  static _forwards(): Map<string, string> {
    return forwards;
  }

  /** Test helper. */
  static _records(zone: string): DnsRecord[] {
    return zones.get(zone) ?? [];
  }
}
