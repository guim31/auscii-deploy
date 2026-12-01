import type {
  DomainAvailability,
  DomainContact,
  DomainOrder,
  DomainProvider,
  DnsRecord,
  DnsRecordType,
  OwnedDomain,
} from "../types";
import { ProviderNotConfiguredError } from "../types";
import { cleanSecret } from "../http-utils";
import { OvhClient, OvhError, query, type FetchLike, type OvhCredentials } from "./ovh-client";
import { assertNotProtected, DEFAULT_PROTECTED_DOMAINS } from "./protected";

export type { OvhCredentials };

/**
 * OVH's email servers, common to all its email offers including the free
 * redirection service of a domain (OVH guide "Add an MX record", values for
 * MX Plan, Email Pro, Exchange, Zimbra).
 */
export const OVH_MX = [
  "1 mx0.mail.ovh.net.",
  "5 mx1.mail.ovh.net.",
  "50 mx2.mail.ovh.net.",
  "100 mx3.mail.ovh.net.",
  "200 mx4.mail.ovh.net.",
];

/** Subsidiary of the agency's OVH account: prices in euros, French VAT. */
const SUBSIDIARY = "FR";
/** French VAT, used only when the cart summary does not give the price with taxes. */
const FALLBACK_VAT = 0.2;
const SUGGEST_TLDS = ["fr", "com", "eu", "net"];
const CHECK_CACHE_MS = 60_000;
/** Tolerance when comparing a price with the confirmed one (rounding of taxes). */
const PRICE_EPSILON = 0.01;
/** How far back a resumed purchase looks for an order already placed. */
const ORDER_LOOKBACK_DAYS = 30;
const ORDER_LOOKBACK_MAX = 30;

type Price = { currencyCode?: string; text?: string; value?: number };
type CartPrice = { label?: string; price?: Price };

/** GET /order/cart/{cartId}/domain (order.cart.ProductInformation). */
export type DomainOffer = {
  action?: string;
  offerId?: string;
  orderable?: boolean;
  pricingMode?: string;
  phase?: string;
  duration?: string[];
  prices?: CartPrice[];
};

type CartItem = { itemId: number; cartId?: string };
type OrderPrices = { withTax?: Price; withoutTax?: Price; tax?: Price };
/** GET /order/cart/{cartId}/summary and GET|POST …/checkout (order.Order). */
type OrderSummary = { orderId?: number | null; prices?: OrderPrices; url?: string | null };
type RequiredConfiguration = { label: string; type?: string; required?: boolean };

/** GET /domain/{serviceName}. */
type DomainDetails = { domain?: string; nameServerType?: "hosted" | "external" | string };
/** GET /domain/{serviceName}/serviceInfos (services.Service). */
type ServiceInfos = {
  status?: string;
  expiration?: string;
  renew?: {
    automatic?: boolean;
    deleteAtExpiration?: boolean;
    forced?: boolean;
    manualPayment?: boolean;
    period?: number;
  };
};
type ZoneRecord = {
  id: number;
  fieldType: string;
  subDomain: string;
  target: string;
  ttl?: number;
};
type OrderDetail = { domain?: string; description?: string };
type Redirection = { id: string; from: string; to: string };

function priceOf(prices: CartPrice[] | undefined, label: string): number | undefined {
  return prices?.find((p) => p.label === label)?.price?.value;
}

function currencyOf(prices: CartPrice[] | undefined): string | undefined {
  return prices?.find((p) => p.price?.currencyCode)?.price?.currencyCode;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Availability from the cart offers. Prices in the offers are before taxes:
 * `withTaxRatio` (from the cart summary) turns them into prices with taxes.
 */
export function availabilityFromOffers(
  fqdn: string,
  offers: DomainOffer[],
  withTaxRatio = 1 + FALLBACK_VAT,
): DomainAvailability {
  if (!offers.length)
    return { fqdn, available: false, reason: "Extension non prise en charge par OVH" };
  const create = offers.find((o) => o.action === "create");
  if (!create) {
    const aftermarket = offers.some((o) => o.pricingMode?.includes("aftermarket"));
    return {
      fqdn,
      available: false,
      reason: aftermarket ? "En vente sur une place de marché, hors outil" : "Déjà enregistré",
    };
  }
  if (create.orderable === false)
    return { fqdn, available: false, reason: "Déjà enregistré ou réservé" };
  const premium = Boolean(create.pricingMode?.includes("premium"));
  const ht = priceOf(create.prices, "TOTAL") ?? priceOf(create.prices, "PRICE");
  const renewHt = priceOf(create.prices, "RENEW");
  return {
    fqdn,
    available: true,
    price: ht !== undefined ? round2(ht * withTaxRatio) : undefined,
    priceBeforeTaxes: ht,
    renewPrice: renewHt ? round2(renewHt * withTaxRatio) : undefined,
    currency: currencyOf(create.prices) ?? "EUR",
    premium,
    reason: premium ? "Domaine premium, prix majoré" : undefined,
  };
}

/** serviceInfos.status → our status. */
export function domainStatusFrom(status: string | undefined): OwnedDomain["status"] {
  if (!status || status === "ok") return "active";
  if (status === "inCreation") return "pending";
  return "other";
}

/** Order ids carry the domain and, once known, the OVH order number: `fqdn#123456`. */
export function orderIdFor(fqdn: string, ovhOrderId?: number | string): string {
  return ovhOrderId !== undefined && ovhOrderId !== "" ? `${fqdn}#${ovhOrderId}` : fqdn;
}

export function parseOrderId(orderId: string): { fqdn: string; ovhOrderId?: number } {
  const [fqdn, raw] = orderId.split("#");
  const n = Number(raw);
  // Ids written by an older version (`fqdn@timestamp`) carry no OVH order number.
  return { fqdn: fqdn.split("@")[0], ovhOrderId: raw && Number.isInteger(n) ? n : undefined };
}

/** `@` and `` are the apex for us and OVH respectively. */
function subDomainOf(name: string): string {
  return name === "@" ? "" : name;
}

/**
 * Value as OVH stores it, for comparisons: TXT targets come back quoted (and
 * split in strings of 255 characters), names may lose their final dot.
 */
export function normalizeTarget(type: string, value: string): string {
  const v = value.trim();
  if (type === "TXT") {
    if (/^"(?:[^"\\]|\\.)*"(?:\s+"(?:[^"\\]|\\.)*")*$/.test(v))
      return (v.match(/"((?:[^"\\]|\\.)*)"/g) ?? [])
        .map((p) => p.slice(1, -1).replace(/\\(.)/g, "$1"))
        .join("");
    return v;
  }
  if (type === "CNAME" || type === "MX" || type === "NS") return v.toLowerCase().replace(/\.$/, "");
  return v.toLowerCase();
}

/** TXT records OVH uses for its web redirection and parking page (`1|www.x.fr`, `3|welcome`). */
export function isOvhRedirectMarker(target: string): boolean {
  return /^"?\d\|/.test(target.trim());
}

/** Configuration items set automatically: the agency holder and default DNS are fine. */
const AUTO_TRUE = new Set(["OWNER_LEGAL_AGE", "ACCEPT_CONDITIONS"]);
const LEFT_DEFAULT = new Set([
  "OWNER_CONTACT",
  "ADMIN_ACCOUNT",
  "TECH_ACCOUNT",
  "DNS",
  "KEEP_DNS",
  "AUTH_INFO",
]);
const BLOCKING: Record<string, string> = {
  REASON: "le registre exige une justification (nom réservé, par exemple un nom de commune)",
  PROTECTED_CODE: "le registre exige un code de déblocage (nom protégé)",
  CLAIMS_NOTICE: "le nom correspond à une marque déposée (avis de revendication)",
  DOMAIN_CONFIG: "l'extension exige des informations particulières",
};

function formatPrice(n: number, currency: string): string {
  return `${n.toFixed(2)} ${currency === "EUR" ? "€" : currency}`;
}

/** Adds a hint when OVH refuses the holder of a .fr (company without SIREN). */
function explainRefusal(message: string): string {
  if (/siren|siret|nationalIdentification|legal|eligib|organi[sz]ation/i.test(message))
    return `${message} Le titulaire est le compte OVH de l'agence : vérifiez dans l'espace client OVH (Mon compte) que la forme juridique, le nom de l'organisation et le SIREN sont renseignés.`;
  return message;
}

/** Real OVHcloud implementation: availability and price, purchase, DNS zone, email redirections. */
export class OvhProvider implements DomainProvider {
  readonly name = "ovh";
  readonly mailServers = OVH_MX;
  private readonly client: OvhClient | null;
  private readonly checkCache = new Map<string, { at: number; value: DomainAvailability }>();

  private readonly protectedDomains: string[];

  /**
   * `protectedDomains` (setting of the same name, auscii.com by default): no
   * purchase, DNS write or email redirection is ever made on them or their
   * subdomains.
   */
  constructor(
    creds: Partial<OvhCredentials> | null,
    fetchImpl?: FetchLike,
    opts: { protectedDomains?: string[] } = {},
  ) {
    this.protectedDomains = opts.protectedDomains ?? DEFAULT_PROTECTED_DOMAINS;
    const ak = cleanSecret(creds?.applicationKey);
    const as = cleanSecret(creds?.applicationSecret);
    const ck = cleanSecret(creds?.consumerKey);
    this.client =
      ak && as && ck
        ? new OvhClient({ applicationKey: ak, applicationSecret: as, consumerKey: ck }, fetchImpl)
        : null;
  }

  private api(): OvhClient {
    if (!this.client)
      throw new ProviderNotConfiguredError(
        "OVH",
        "Clés API OVH manquantes (Paramètres > Services connectés).",
      );
    return this.client;
  }

  private async createCart(description: string): Promise<string> {
    const { data } = await this.api().request<{ cartId: string }>("POST", "/order/cart", {
      body: { ovhSubsidiary: SUBSIDIARY, description },
    });
    return data.cartId;
  }

  private async offers(cartId: string, fqdn: string): Promise<DomainOffer[]> {
    const { data } = await this.api().request<DomainOffer[]>(
      "GET",
      `/order/cart/${encodeURIComponent(cartId)}/domain${query({ domain: fqdn })}`,
    );
    return Array.isArray(data) ? data : [];
  }

  private async addDomain(cartId: string, fqdn: string, offer: DomainOffer): Promise<number> {
    const body: Record<string, unknown> = { domain: fqdn, duration: "P1Y", quantity: 1 };
    if (offer.pricingMode?.startsWith("create-")) body.pricingMode = offer.pricingMode;
    const { data } = await this.api().request<CartItem>(
      "POST",
      `/order/cart/${encodeURIComponent(cartId)}/domain`,
      { body },
    );
    return data.itemId;
  }

  async check(fqdn: string, opts: { fresh?: boolean } = {}): Promise<DomainAvailability> {
    const name = fqdn.toLowerCase();
    const cached = this.checkCache.get(name);
    if (!opts.fresh && cached && Date.now() - cached.at < CHECK_CACHE_MS) return cached.value;
    const cartId = await this.createCart("auscii-deploy: disponibilité");
    const offers = await this.offers(cartId, name);
    let value = availabilityFromOffers(name, offers);
    const create = offers.find((o) => o.action === "create");
    if (value.available && create) {
      // The offers are before taxes; the cart summary gives the total with taxes.
      // Best effort: the estimate with French VAT stays if it fails.
      try {
        await this.addDomain(cartId, name, create);
        const { data } = await this.api().request<OrderSummary>(
          "GET",
          `/order/cart/${encodeURIComponent(cartId)}/summary`,
        );
        const withTax = data?.prices?.withTax?.value;
        const withoutTax = data?.prices?.withoutTax?.value;
        if (withTax !== undefined && withoutTax) {
          value = availabilityFromOffers(name, offers, withTax / withoutTax);
          value.price = withTax;
          value.priceBeforeTaxes = withoutTax;
        }
      } catch (err) {
        if (err instanceof OvhError && (err.status === 401 || err.status === 403)) throw err;
      }
    }
    this.checkCache.set(name, { at: Date.now(), value });
    return value;
  }

  async suggest(base: string): Promise<DomainAvailability[]> {
    const label = base.toLowerCase().split(".")[0];
    return Promise.all(
      SUGGEST_TLDS.map((tld) =>
        this.check(`${label}.${tld}`).catch((err): DomainAvailability => ({
          fqdn: `${label}.${tld}`,
          available: false,
          reason: err instanceof Error ? err.message : "erreur",
        })),
      ),
    );
  }

  /**
   * Buys a domain, safely:
   * - a domain already in the account, or already ordered in the last 30 days,
   *   is never ordered again (resume after a crash or a timeout);
   * - the price with taxes is read from the cart checkout (GET, no order) and
   *   must not exceed the confirmed one;
   * - the order is paid with the default payment method of the account.
   * The holder is the OVH account of the agency (its legal details and SIREN
   * are set in the OVH customer area), so `contact` is not sent.
   * Throws when the price changed; returns a "failed" order when OVH refuses.
   */
  async register(
    fqdn: string,
    contact: DomainContact,
    opts: { expectedPrice?: number; currency?: string } = {},
  ): Promise<DomainOrder> {
    void contact;
    const name = fqdn.toLowerCase();
    assertNotProtected(name, this.protectedDomains);
    const existing = await this.getDomain(name);
    if (existing) {
      return existing.status === "active"
        ? {
            orderId: name,
            status: "registered",
            expiresAt: existing.expiresAt,
            message: "Domaine déjà présent dans le compte OVH : aucun nouvel achat.",
          }
        : {
            orderId: name,
            status: "pending",
            message: "Domaine déjà commandé, enregistrement en cours chez OVH.",
          };
    }
    const previous = await this.findOrder(name);
    if (previous !== null)
      return {
        orderId: orderIdFor(name, previous),
        status: "pending",
        message: `Commande OVH n° ${previous} déjà passée pour ${name} : aucun nouvel achat.`,
      };

    const fail = (message: string): DomainOrder => ({ orderId: name, status: "failed", message });

    const cartId = await this.createCart(`auscii-deploy: achat ${name}`);
    const cart = encodeURIComponent(cartId);
    await this.api().request("POST", `/order/cart/${cart}/assign`);
    const offers = await this.offers(cartId, name);
    const availability = availabilityFromOffers(name, offers);
    const offer = offers.find((o) => o.action === "create");
    if (!availability.available || !offer)
      return fail(`${name} n'est plus disponible : ${availability.reason ?? "refusé par OVH"}.`);
    if (availability.premium && opts.expectedPrice === undefined)
      throw new Error(
        `Achat de ${name} annulé : domaine premium, son prix doit être confirmé explicitement.`,
      );

    let itemId: number;
    try {
      itemId = await this.addDomain(cartId, name, offer);
      const { data: required } = await this.api().request<RequiredConfiguration[]>(
        "GET",
        `/order/cart/${cart}/item/${itemId}/requiredConfiguration`,
      );
      for (const conf of required ?? []) {
        if (BLOCKING[conf.label])
          return fail(`Achat de ${name} impossible depuis l'outil : ${BLOCKING[conf.label]}.`);
        if (AUTO_TRUE.has(conf.label))
          await this.api().request("POST", `/order/cart/${cart}/item/${itemId}/configuration`, {
            body: { label: conf.label, value: "true" },
          });
        else if (!LEFT_DEFAULT.has(conf.label) && conf.required)
          return fail(
            `Achat de ${name} impossible depuis l'outil : OVH demande « ${conf.label} ».`,
          );
      }
    } catch (err) {
      if (
        err instanceof OvhError &&
        err.status >= 400 &&
        err.status < 500 &&
        err.status !== 401 &&
        err.status !== 403
      )
        return fail(`Commande refusée par OVH avant achat : ${explainRefusal(err.message)}`);
      throw err;
    }

    // Dry run: validates the cart (holder eligibility) and gives the final price.
    let checkout: OrderSummary;
    try {
      checkout = (await this.api().request<OrderSummary>("GET", `/order/cart/${cart}/checkout`))
        .data;
    } catch (err) {
      if (
        err instanceof OvhError &&
        err.status >= 400 &&
        err.status < 500 &&
        err.status !== 401 &&
        err.status !== 403
      )
        return fail(`Validation refusée avant achat : ${explainRefusal(err.message)}`);
      throw err;
    }
    const total = checkout?.prices?.withTax;
    const currency = total?.currencyCode ?? availability.currency ?? "EUR";
    if (total?.value === undefined)
      throw new Error(
        `Achat de ${name} annulé : OVH n'a pas renvoyé de prix, impossible de vérifier le montant confirmé.`,
      );
    if (opts.currency && opts.currency !== currency)
      throw new Error(
        `Achat de ${name} annulé : OVH facture en ${currency}, le prix confirmé était en ${opts.currency}.`,
      );
    if (opts.expectedPrice !== undefined && total.value > opts.expectedPrice + PRICE_EPSILON)
      throw new Error(
        `Achat de ${name} annulé : le prix est passé à ${formatPrice(total.value, currency)} au lieu de ${formatPrice(opts.expectedPrice, currency)} confirmés. Rien n'a été acheté : confirmez le nouveau prix.`,
      );

    const { data: methods } = await this.api().request<number[]>(
      "GET",
      `/me/payment/method${query({ default: "true" })}`,
    );
    if (!methods?.length)
      return fail(
        "Aucun moyen de paiement par défaut sur le compte OVH : ajoutez-en un (espace client OVH > Moyens de paiement), puis relancez. Rien n'a été acheté.",
      );

    const { data: order } = await this.api().request<OrderSummary>(
      "POST",
      `/order/cart/${cart}/checkout`,
      { body: { autoPayWithPreferredPaymentMethod: true, waiveRetractationPeriod: true } },
    );
    const ovhOrderId = order?.orderId ?? undefined;
    return {
      orderId: orderIdFor(name, ovhOrderId ?? undefined),
      status: "pending",
      message: ovhOrderId
        ? `Commande OVH n° ${ovhOrderId} passée (${formatPrice(total.value, currency)} TTC)`
        : "Commande envoyée à OVH",
    };
  }

  /**
   * Recent order of the account for this domain (not cancelled), from
   * /me/order and its details. Bounded: the last 30 orders of 30 days.
   */
  private async findOrder(fqdn: string): Promise<number | null> {
    const from = new Date(Date.now() - ORDER_LOOKBACK_DAYS * 86_400_000).toISOString();
    const { data: ids } = await this.api().request<number[]>(
      "GET",
      `/me/order${query({ "date.from": from })}`,
    );
    const recent = [...(ids ?? [])].sort((a, b) => b - a).slice(0, ORDER_LOOKBACK_MAX);
    for (const id of recent) {
      const { data: detailIds } = await this.api().request<number[]>(
        "GET",
        `/me/order/${id}/details`,
      );
      for (const detailId of detailIds ?? []) {
        const { data: detail } = await this.api().request<OrderDetail>(
          "GET",
          `/me/order/${id}/details/${detailId}`,
        );
        const matches =
          detail?.domain?.toLowerCase() === fqdn ||
          (detail?.description ?? "").toLowerCase().split(/\s+/).includes(fqdn);
        if (!matches) continue;
        const { data: status } = await this.api().request<string>("GET", `/me/order/${id}/status`);
        if (status === "cancelled" || status === "cancelling") break;
        return id;
      }
    }
    return null;
  }

  /**
   * Status of an order: registered once the domain is in the account and
   * active; otherwise read from the OVH order (paid, delivering, cancelled…).
   * Enables automatic renewal once registered.
   */
  async getOrder(orderId: string): Promise<DomainOrder> {
    const { fqdn, ovhOrderId } = parseOrderId(orderId);
    const domain = await this.getDomain(fqdn);
    if (domain?.status === "active") {
      const order: DomainOrder = { orderId, status: "registered", expiresAt: domain.expiresAt };
      if (!domain.autorenew) {
        try {
          await this.enableAutorenew(fqdn);
        } catch (err) {
          order.message = `Renouvellement automatique non activé : ${err instanceof Error ? err.message : String(err)}`;
        }
      }
      return order;
    }
    if (domain?.status === "pending")
      return { orderId, status: "pending", message: "Création en cours auprès du registre" };
    if (domain)
      return {
        orderId,
        status: "pending",
        message: `Domaine présent chez OVH mais bloqué (${(domain.registryStatus ?? []).join(", ") || "statut inconnu"}) : vérifiez-le dans l'espace client OVH.`,
      };
    const id = ovhOrderId ?? (await this.findOrder(fqdn)) ?? undefined;
    if (id === undefined)
      return { orderId, status: "pending", message: "Enregistrement en cours chez OVH" };
    const { data: status } = await this.api().request<string>("GET", `/me/order/${id}/status`);
    switch (status) {
      case "cancelled":
      case "cancelling":
        return {
          orderId,
          status: "failed",
          message: `La commande OVH n° ${id} a été annulée (paiement refusé ou délai dépassé). Vérifiez les commandes et le moyen de paiement dans l'espace client OVH.`,
        };
      case "notPaid":
        return {
          orderId,
          status: "pending",
          message: `Commande OVH n° ${id} non payée : vérifiez le moyen de paiement par défaut dans l'espace client OVH, ou payez la commande.`,
        };
      case "documentsRequested":
        return {
          orderId,
          status: "pending",
          message: `OVH demande des justificatifs pour la commande n° ${id} (espace client OVH > Commandes).`,
        };
      default:
        return {
          orderId,
          status: "pending",
          message: `Commande OVH n° ${id} : ${status === "delivered" ? "livrée, le domaine arrive dans le compte" : "en cours de traitement"}.`,
        };
    }
  }

  private async enableAutorenew(fqdn: string): Promise<void> {
    await this.api().request("PUT", `/domain/${encodeURIComponent(fqdn)}/serviceInfos`, {
      body: { renew: { automatic: true, deleteAtExpiration: false, forced: false, period: 1 } },
    });
  }

  async getDomain(fqdn: string): Promise<OwnedDomain | null> {
    const name = fqdn.toLowerCase();
    const path = `/domain/${encodeURIComponent(name)}`;
    let details: DomainDetails;
    try {
      details = (await this.api().request<DomainDetails>("GET", path)).data;
    } catch (err) {
      if (err instanceof OvhError && err.status === 404) return null;
      throw err;
    }
    const { data: info } = await this.api().request<ServiceInfos>("GET", `${path}/serviceInfos`);
    return {
      fqdn: details?.domain ?? name,
      status: domainStatusFrom(info?.status),
      expiresAt: info?.expiration ? new Date(info.expiration) : undefined,
      usesProviderDns: await this.usesOvhDns(name, details),
      autorenew: Boolean(info?.renew?.automatic),
      registryStatus: info?.status ? [info.status] : [],
    };
  }

  /**
   * `hosted`: the zone is OVH's. `external`: the records can still be written
   * when the name servers are OVH's (dnsXX.ovh.net, nsXX.ovh.net) and the zone
   * exists in the account.
   */
  private async usesOvhDns(fqdn: string, details: DomainDetails): Promise<boolean> {
    if (details?.nameServerType === "hosted") return true;
    const path = `/domain/${encodeURIComponent(fqdn)}`;
    try {
      const { data: ids } = await this.api().request<number[]>("GET", `${path}/nameServer`);
      if (!ids?.length) return false;
      for (const id of ids) {
        const { data: ns } = await this.api().request<{ host?: string }>(
          "GET",
          `${path}/nameServer/${id}`,
        );
        if (!/\.ovh\.(net|ca)\.?$/i.test(ns?.host ?? "")) return false;
      }
      await this.api().request("GET", `/domain/zone/${encodeURIComponent(fqdn)}`);
      return true;
    } catch (err) {
      if (err instanceof OvhError && err.status === 404) return false;
      throw err;
    }
  }

  async listOwned(): Promise<string[]> {
    const { data } = await this.api().request<string[]>("GET", "/domain");
    return data ?? [];
  }

  private async records(zone: string, sub: string, type: string): Promise<ZoneRecord[]> {
    const base = `/domain/zone/${encodeURIComponent(zone)}/record`;
    // subDomain= (empty) targets the apex; details are filtered again below.
    const qs = `?fieldType=${encodeURIComponent(type)}&subDomain=${encodeURIComponent(sub)}`;
    const { data: ids } = await this.api().request<number[]>("GET", base + qs);
    const out: ZoneRecord[] = [];
    for (const id of ids ?? []) {
      const { data } = await this.api().request<ZoneRecord>("GET", `${base}/${id}`);
      if (data && data.fieldType === type && (data.subDomain ?? "") === sub) out.push(data);
    }
    return out;
  }

  private async deleteRecord(zone: string, id: number): Promise<void> {
    await this.api().request("DELETE", `/domain/zone/${encodeURIComponent(zone)}/record/${id}`, {
      expect: [200, 204, 404],
    });
  }

  /** Applies the zone changes: OVH serves nothing new until the zone is refreshed. */
  private async refresh(zone: string): Promise<void> {
    await this.api().request("POST", `/domain/zone/${encodeURIComponent(zone)}/refresh`);
  }

  /**
   * Replaces each rrset (name and type) with the given values: values already
   * present are kept, the others deleted, the missing ones created, then the
   * zone is refreshed once. Writing an address (A, AAAA, CNAME) also removes
   * OVH's parking and web redirection markers (TXT `1|…`, `3|welcome`) on that
   * name. OVH has no ALIAS type: it is refused.
   */
  async setRecords(zone: string, records: DnsRecord[]): Promise<void> {
    assertNotProtected(zone, this.protectedDomains);
    let changed = false;
    for (const r of records) {
      if (r.type === "ALIAS")
        throw new Error(
          `OVH ne gère pas les enregistrements ALIAS (${r.name}.${zone}) : utilisez un enregistrement A.`,
        );
      const sub = subDomainOf(r.name);
      const ttl = r.ttl ?? 300;
      const wanted = new Map(r.values.map((v) => [normalizeTarget(r.type, v), v]));
      for (const existing of await this.records(zone, sub, r.type)) {
        const key = normalizeTarget(r.type, existing.target);
        if (wanted.has(key) && (existing.ttl ?? ttl) === ttl) wanted.delete(key);
        else {
          await this.deleteRecord(zone, existing.id);
          changed = true;
        }
      }
      for (const value of wanted.values()) {
        await this.api().request("POST", `/domain/zone/${encodeURIComponent(zone)}/record`, {
          body: {
            fieldType: r.type,
            subDomain: sub,
            target: r.type === "TXT" ? normalizeTarget("TXT", value) : value.trim(),
            ttl,
          },
        });
        changed = true;
      }
      if (r.type === "A" || r.type === "AAAA" || r.type === "CNAME") {
        for (const txt of await this.records(zone, sub, "TXT")) {
          if (!isOvhRedirectMarker(txt.target)) continue;
          await this.deleteRecord(zone, txt.id);
          changed = true;
        }
      }
    }
    if (changed) await this.refresh(zone);
  }

  async deleteRecords(
    zone: string,
    name: string,
    types: DnsRecordType[],
  ): Promise<DnsRecordType[]> {
    assertNotProtected(zone, this.protectedDomains);
    const removed: DnsRecordType[] = [];
    const sub = subDomainOf(name);
    for (const type of types) {
      if (type === "ALIAS") continue; // does not exist at OVH
      const found = await this.records(zone, sub, type);
      for (const r of found) await this.deleteRecord(zone, r.id);
      if (found.length) removed.push(type);
    }
    if (removed.length) await this.refresh(zone);
    return removed;
  }

  /**
   * Email redirection `local@fqdn` → destination, with OVH's free redirection
   * service of the domain (/email/domain/{domain}/redirection). An existing
   * redirection of the address to another destination is replaced.
   */
  async setMailForward(fqdn: string, local: string, destination: string): Promise<void> {
    assertNotProtected(fqdn, this.protectedDomains);
    const domain = encodeURIComponent(fqdn.toLowerCase());
    const from = `${local}@${fqdn}`.toLowerCase();
    const base = `/email/domain/${domain}/redirection`;
    let ids: string[];
    try {
      ids = (await this.api().request<string[]>("GET", `${base}${query({ from })}`)).data ?? [];
    } catch (err) {
      if (err instanceof OvhError && err.status === 404)
        throw new OvhError(
          `Le service email de ${fqdn} est introuvable chez OVH : vérifiez dans l'espace client OVH (Web Cloud > Emails) que le domaine dispose des redirections gratuites ou d'une offre email.`,
          404,
        );
      throw err;
    }
    let done = false;
    for (const id of ids) {
      const { data } = await this.api().request<Redirection>(
        "GET",
        `${base}/${encodeURIComponent(id)}`,
      );
      if (data?.from?.toLowerCase() !== from) continue;
      if (!done && data.to.toLowerCase() === destination.toLowerCase()) done = true;
      else
        await this.api().request("DELETE", `${base}/${encodeURIComponent(id)}`, {
          expect: [200, 204, 404],
        });
    }
    if (!done)
      await this.api().request("POST", base, {
        body: { from, to: destination, localCopy: false },
      });
  }

  /** Used by the settings "Tester la connexion" button: GET /me, read-only. */
  async whoAmI(): Promise<{ nichandle: string; organisation?: string; subsidiary?: string }> {
    const { data } = await this.api().request<{
      nichandle?: string;
      organisation?: string;
      ovhSubsidiary?: string;
    }>("GET", "/me");
    return {
      nichandle: data?.nichandle ?? "?",
      organisation: data?.organisation || undefined,
      subsidiary: data?.ovhSubsidiary,
    };
  }
}
