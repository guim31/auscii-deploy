import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ProviderNotConfiguredError } from "../types";
import {
  availabilityFromOffers,
  domainStatusFrom,
  isOvhRedirectMarker,
  normalizeTarget,
  orderIdFor,
  OvhProvider,
  parseOrderId,
  type DomainOffer,
} from "./ovh";
import { describeOvhError, OvhClient, OvhError, ovhSignature } from "./ovh-client";
import { DEFAULT_PROTECTED_DOMAINS, ProtectedDomainError, protectedDomainOf } from "./protected";

type Call = { method: string; url: string; headers: Record<string, string>; body: unknown };
type Reply = { status: number; body?: unknown };
type Route = (call: Call, n: number) => Reply;

const API = "https://eu.api.ovh.com/1.0";
const CREDS = {
  applicationKey: "app-key-1",
  applicationSecret: "app-secret-1",
  consumerKey: "consumer-1",
};
const OVH_TIME = 1_764_000_000;

/**
 * Fake OVH API. Routes match by substring of "METHOD URL", first declared
 * wins: declare specific paths first. /auth/time is always answered.
 */
function fakeFetch(routes: Record<string, Route>) {
  const calls: Call[] = [];
  const counts: Record<string, number> = {};
  const impl = async (url: string, init?: RequestInit) => {
    const call: Call = {
      method: init?.method ?? "GET",
      url,
      headers: (init?.headers as Record<string, string>) ?? {},
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    if (url === `${API}/auth/time`) return new Response(String(OVH_TIME), { status: 200 });
    calls.push(call);
    const key = Object.keys(routes).find((k) => `${call.method} ${url}`.includes(k));
    if (!key)
      return new Response(JSON.stringify({ class: "Client::NotFound", message: "no route" }), {
        status: 404,
      });
    counts[key] = (counts[key] ?? 0) + 1;
    const r = routes[key](call, counts[key]);
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), {
      status: r.status,
    });
  };
  return { impl, calls };
}

const ok =
  (body?: unknown): Route =>
  () => ({ status: 200, body });
const notFound: Route = () => ({ status: 404, body: { class: "Client::NotFound", message: "nf" } });

function price(label: string, value: number) {
  return { label, price: { currencyCode: "EUR", text: `${value} €`, value } };
}

/** As in OVH's "Order a domain name" guide: prices before taxes. */
const OFFER_FR: DomainOffer = {
  action: "create",
  offerId: "fr-create",
  orderable: true,
  phase: "ga",
  duration: ["P1Y"],
  pricingMode: "create-default",
  prices: [price("PRICE", 6.49), price("RENEW", 6.49), price("FEE", 0), price("TOTAL", 6.49)],
};
const OFFER_PREMIUM: DomainOffer = {
  ...OFFER_FR,
  pricingMode: "create-premium",
  prices: [price("TOTAL", 1000), price("RENEW", 1000)],
};
const SUMMARY_FR = {
  orderId: null,
  prices: {
    withoutTax: { currencyCode: "EUR", value: 6.49 },
    tax: { currencyCode: "EUR", value: 1.3 },
    withTax: { currencyCode: "EUR", value: 7.79 },
  },
};

/** Routes of a successful purchase of boulangerie-dupont.fr. */
function purchaseRoutes(over: Record<string, Route> = {}): Record<string, Route> {
  const base: Record<string, Route> = {
    [`GET ${API}/domain/boulangerie-dupont.fr`]: notFound,
    [`GET ${API}/me/order?`]: ok([]),
    [`POST ${API}/order/cart/cart-1/assign`]: ok(null),
    [`POST ${API}/order/cart/cart-1/domain`]: ok({ cartId: "cart-1", itemId: 42 }),
    [`GET ${API}/order/cart/cart-1/domain?`]: ok([OFFER_FR]),
    [`GET ${API}/order/cart/cart-1/item/42/requiredConfiguration`]: ok([
      { label: "OWNER_LEGAL_AGE", type: "bool" },
      { label: "OWNER_CONTACT", type: "/me/contact" },
      { label: "ADMIN_ACCOUNT", type: "Nichandle" },
      { label: "DNS", type: "String" },
    ]),
    [`POST ${API}/order/cart/cart-1/item/42/configuration`]: (c) => ({
      status: 200,
      body: { id: 1, ...(c.body as object) },
    }),
    [`GET ${API}/order/cart/cart-1/checkout`]: ok(SUMMARY_FR),
    [`GET ${API}/me/payment/method?default=true`]: ok([777]),
    [`POST ${API}/order/cart/cart-1/checkout`]: ok({ ...SUMMARY_FR, orderId: 123456 }),
    [`POST ${API}/order/cart`]: ok({ cartId: "cart-1", items: [] }),
  };
  // Overrides come first (routes are matched in order) and replace the base route.
  return { ...over, ...Object.fromEntries(Object.entries(base).filter(([k]) => !(k in over))) };
}

describe("signature", () => {
  it("follows OVH's formula: $1$ + sha1(AS+CK+METHOD+URL+BODY+TS)", () => {
    const expected = `$1$${createHash("sha1").update("as+ck+GET+https://eu.api.ovh.com/1.0/me++1700000000").digest("hex")}`;
    expect(ovhSignature("as", "ck", "get", "https://eu.api.ovh.com/1.0/me", "", 1700000000)).toBe(
      expected,
    );
  });

  it("signs every call with the server time and the exact body sent", async () => {
    const { impl, calls } = fakeFetch({ [`POST ${API}/domain/zone/x.fr/record`]: ok({}) });
    // Local clock 100 s late: the OVH time is used.
    const client = new OvhClient(CREDS, impl, 5000, {}, () => (OVH_TIME - 100) * 1000);
    await client.request("POST", "/domain/zone/x.fr/record", { body: { fieldType: "A" } });
    const h = calls[0].headers;
    expect(h["X-Ovh-Application"]).toBe("app-key-1");
    expect(h["X-Ovh-Consumer"]).toBe("consumer-1");
    expect(h["X-Ovh-Timestamp"]).toBe(String(OVH_TIME));
    expect(h["X-Ovh-Signature"]).toBe(
      ovhSignature(
        "app-secret-1",
        "consumer-1",
        "POST",
        `${API}/domain/zone/x.fr/record`,
        '{"fieldType":"A"}',
        OVH_TIME,
      ),
    );
    expect(JSON.stringify(h)).not.toContain("app-secret-1");
  });
});

describe("pure helpers", () => {
  it("reads availability, prices with taxes and premium from the offers", () => {
    expect(availabilityFromOffers("a.fr", [OFFER_FR])).toMatchObject({
      available: true,
      priceBeforeTaxes: 6.49,
      price: 7.79,
      renewPrice: 7.79,
      currency: "EUR",
      premium: false,
    });
    expect(availabilityFromOffers("paris.fr", [OFFER_PREMIUM])).toMatchObject({
      available: true,
      premium: true,
      price: 1200,
    });
    expect(
      availabilityFromOffers("google.fr", [
        { action: "transfer", pricingMode: "transfer-default" },
      ]),
    ).toMatchObject({ available: false, reason: "Déjà enregistré" });
    expect(availabilityFromOffers("x.zz", []).reason).toMatch(/Extension/);
    expect(availabilityFromOffers("a.fr", [{ ...OFFER_FR, orderable: false }]).available).toBe(
      false,
    );
    const noRenew = availabilityFromOffers("a.fr", [{ ...OFFER_FR, prices: [price("TOTAL", 5)] }]);
    expect(noRenew.renewPrice).toBeUndefined();
  });

  it("maps statuses, order ids and record values", () => {
    expect(domainStatusFrom("ok")).toBe("active");
    expect(domainStatusFrom("inCreation")).toBe("pending");
    expect(domainStatusFrom("expired")).toBe("other");
    expect(parseOrderId(orderIdFor("a.fr", 12))).toEqual({ fqdn: "a.fr", ovhOrderId: 12 });
    expect(parseOrderId("a.fr")).toEqual({ fqdn: "a.fr", ovhOrderId: undefined });
    expect(parseOrderId("a.fr@1700000000000")).toEqual({ fqdn: "a.fr", ovhOrderId: undefined });
    expect(normalizeTarget("TXT", '"v=spf1 include:mx.ovh.com ~all"')).toBe(
      "v=spf1 include:mx.ovh.com ~all",
    );
    expect(normalizeTarget("TXT", '"p=AAA" "BBB"')).toBe("p=AAABBB");
    expect(normalizeTarget("TXT", "v=spf1 -all")).toBe("v=spf1 -all");
    expect(normalizeTarget("MX", "1 MX0.mail.ovh.net.")).toBe("1 mx0.mail.ovh.net");
    expect(isOvhRedirectMarker('"3|welcome"')).toBe(true);
    expect(isOvhRedirectMarker("1|www.dupont.fr")).toBe(true);
    expect(isOvhRedirectMarker("v=spf1 -all")).toBe(false);
  });

  it("translates the usual errors", () => {
    expect(describeOvhError(401, { message: "Invalid signature" }, "x")).toMatch(/Clés OVH/);
    expect(describeOvhError(403, { message: "This call has not been granted" }, "x")).toMatch(
      /droits/,
    );
    expect(describeOvhError(429, null, "x")).toMatch(/Trop de requêtes/);
  });
});

describe("OvhProvider: availability", () => {
  it("reads the price with taxes from the cart summary, then caches", async () => {
    const { impl, calls } = fakeFetch(
      purchaseRoutes({ [`GET ${API}/order/cart/cart-1/summary`]: ok(SUMMARY_FR) }),
    );
    const p = new OvhProvider(CREDS, impl);
    const a = await p.check("Boulangerie-Dupont.fr");
    expect(a).toMatchObject({
      fqdn: "boulangerie-dupont.fr",
      available: true,
      price: 7.79,
      priceBeforeTaxes: 6.49,
      renewPrice: 7.79,
    });
    const n = calls.length;
    await p.check("boulangerie-dupont.fr");
    expect(calls.length).toBe(n);
    expect(calls[0].body).toMatchObject({ ovhSubsidiary: "FR" });
    expect(calls.some((c) => c.url.includes("/assign"))).toBe(false);
    expect(calls.some((c) => c.method === "POST" && c.url.endsWith("/checkout"))).toBe(false);
  });

  it("falls back on French VAT when the summary fails", async () => {
    const { impl } = fakeFetch(
      purchaseRoutes({
        [`GET ${API}/order/cart/cart-1/summary`]: () => ({ status: 500, body: {} }),
      }),
    );
    const a = await new OvhProvider(CREDS, impl).check("boulangerie-dupont.fr");
    expect(a).toMatchObject({ available: true, price: 7.79 });
  });

  it("reports a taken name", async () => {
    const { impl } = fakeFetch({
      [`GET ${API}/order/cart/cart-1/domain?`]: ok([
        { action: "transfer", pricingMode: "transfer-default", orderable: true },
      ]),
      [`POST ${API}/order/cart`]: ok({ cartId: "cart-1" }),
    });
    expect(await new OvhProvider(CREDS, impl).check("google.fr")).toMatchObject({
      available: false,
    });
  });
});

describe("OvhProvider: purchase", () => {
  it("assigns, configures, checks the price, then orders with the default payment method", async () => {
    const { impl, calls } = fakeFetch(purchaseRoutes());
    const p = new OvhProvider(CREDS, impl);
    const order = await p.register(
      "boulangerie-dupont.fr",
      { email: "contact@auscii.com" },
      { expectedPrice: 7.79, currency: "EUR" },
    );
    expect(order).toMatchObject({ status: "pending", orderId: "boulangerie-dupont.fr#123456" });
    const posts = calls.filter((c) => c.method === "POST").map((c) => c.url.replace(API, ""));
    expect(posts).toEqual([
      "/order/cart",
      "/order/cart/cart-1/assign",
      "/order/cart/cart-1/domain",
      "/order/cart/cart-1/item/42/configuration",
      "/order/cart/cart-1/checkout",
    ]);
    const config = calls.find((c) => c.url.endsWith("/configuration"));
    expect(config?.body).toEqual({ label: "OWNER_LEGAL_AGE", value: "true" });
    const item = calls.find((c) => c.method === "POST" && c.url.endsWith("/cart-1/domain"));
    expect(item?.body).toMatchObject({
      domain: "boulangerie-dupont.fr",
      duration: "P1Y",
      pricingMode: "create-default",
    });
    const checkout = calls.find((c) => c.method === "POST" && c.url.endsWith("/checkout"));
    expect(checkout?.body).toEqual({
      autoPayWithPreferredPaymentMethod: true,
      waiveRetractationPeriod: true,
    });
    // The dry run precedes the order.
    const dry = calls.findIndex((c) => c.method === "GET" && c.url.endsWith("/checkout"));
    expect(dry).toBeGreaterThan(-1);
    expect(dry).toBeLessThan(calls.indexOf(checkout!));
  });

  it("refuses to buy above the confirmed price, without any order", async () => {
    const { impl, calls } = fakeFetch(purchaseRoutes());
    const p = new OvhProvider(CREDS, impl);
    await expect(
      p.register(
        "boulangerie-dupont.fr",
        { email: "a@b.c" },
        { expectedPrice: 6, currency: "EUR" },
      ),
    ).rejects.toThrow(/7\.79 € au lieu de 6\.00 €/);
    await expect(
      p.register(
        "boulangerie-dupont.fr",
        { email: "a@b.c" },
        { expectedPrice: 9, currency: "USD" },
      ),
    ).rejects.toThrow(/EUR/);
    expect(calls.some((c) => c.method === "POST" && c.url.endsWith("/checkout"))).toBe(false);
  });

  it("accepts a price within one cent of the confirmed one", async () => {
    const { impl } = fakeFetch(purchaseRoutes());
    const order = await new OvhProvider(CREDS, impl).register(
      "boulangerie-dupont.fr",
      { email: "a@b.c" },
      { expectedPrice: 7.78 },
    );
    expect(order.status).toBe("pending");
  });

  it("never buys a premium name without a confirmed price", async () => {
    const { impl, calls } = fakeFetch(
      purchaseRoutes({ [`GET ${API}/order/cart/cart-1/domain?`]: ok([OFFER_PREMIUM]) }),
    );
    await expect(
      new OvhProvider(CREDS, impl).register("boulangerie-dupont.fr", { email: "a@b.c" }),
    ).rejects.toThrow(/premium/);
    expect(calls.some((c) => c.method === "POST" && c.url.endsWith("/checkout"))).toBe(false);
  });

  it("never buys a domain already in the account (resume after a crash)", async () => {
    const { impl, calls } = fakeFetch({
      [`GET ${API}/domain/dupont.fr/serviceInfos`]: (_c, n) => ({
        status: 200,
        body: { status: n === 1 ? "inCreation" : "ok", expiration: "2027-12-01" },
      }),
      [`GET ${API}/domain/dupont.fr`]: ok({ domain: "dupont.fr", nameServerType: "hosted" }),
    });
    const p = new OvhProvider(CREDS, impl);
    expect((await p.register("dupont.fr", { email: "a@b.c" }, { expectedPrice: 8 })).status).toBe(
      "pending",
    );
    const again = await p.register("dupont.fr", { email: "a@b.c" }, { expectedPrice: 8 });
    expect(again).toMatchObject({ status: "registered" });
    expect(calls.some((c) => c.url.includes("/order/cart"))).toBe(false);
  });

  it("never orders twice: an order placed before a crash is found in /me/order", async () => {
    const { impl, calls } = fakeFetch({
      [`GET ${API}/domain/dupont.fr`]: notFound,
      [`GET ${API}/me/order?`]: (c) => {
        expect(new URL(c.url).searchParams.get("date.from")).toMatch(/^\d{4}-\d{2}-\d{2}T/);
        return { status: 200, body: [100, 200] };
      },
      [`GET ${API}/me/order/200/details/`]: ok({ domain: "autre.fr", description: "autre.fr" }),
      [`GET ${API}/me/order/200/details`]: ok([1]),
      [`GET ${API}/me/order/100/details/`]: ok({
        domain: "dupont.fr",
        description: "dupont.fr - .fr demande d'enregistrement - 12 mois",
      }),
      [`GET ${API}/me/order/100/details`]: ok([5]),
      [`GET ${API}/me/order/100/status`]: ok("delivering"),
    });
    const order = await new OvhProvider(CREDS, impl).register(
      "dupont.fr",
      { email: "a@b.c" },
      {
        expectedPrice: 8,
      },
    );
    expect(order).toMatchObject({ status: "pending", orderId: "dupont.fr#100" });
    expect(calls.some((c) => c.url.includes("/order/cart"))).toBe(false);
  });

  it("ignores a cancelled earlier order", async () => {
    const { impl } = fakeFetch(
      purchaseRoutes({
        [`GET ${API}/me/order?`]: ok([100]),
        [`GET ${API}/me/order/100/details/`]: ok({ domain: "boulangerie-dupont.fr" }),
        [`GET ${API}/me/order/100/details`]: ok([5]),
        [`GET ${API}/me/order/100/status`]: ok("cancelled"),
      }),
    );
    const order = await new OvhProvider(CREDS, impl).register(
      "boulangerie-dupont.fr",
      { email: "a@b.c" },
      { expectedPrice: 7.79 },
    );
    expect(order.orderId).toBe("boulangerie-dupont.fr#123456");
  });

  it("fails without buying when the account has no default payment method", async () => {
    const { impl, calls } = fakeFetch(
      purchaseRoutes({ [`GET ${API}/me/payment/method?default=true`]: ok([]) }),
    );
    const order = await new OvhProvider(CREDS, impl).register(
      "boulangerie-dupont.fr",
      { email: "a@b.c" },
      { expectedPrice: 7.79 },
    );
    expect(order.status).toBe("failed");
    expect(order.message).toMatch(/moyen de paiement par défaut/);
    expect(calls.some((c) => c.method === "POST" && c.url.endsWith("/checkout"))).toBe(false);
  });

  it("stops on a configuration the tool cannot answer (trademark claim)", async () => {
    const { impl, calls } = fakeFetch(
      purchaseRoutes({
        [`GET ${API}/order/cart/cart-1/item/42/requiredConfiguration`]: ok([
          { label: "OWNER_LEGAL_AGE", type: "bool" },
          { label: "CLAIMS_NOTICE", type: "String" },
        ]),
      }),
    );
    const order = await new OvhProvider(CREDS, impl).register(
      "boulangerie-dupont.fr",
      { email: "a@b.c" },
      { expectedPrice: 7.79 },
    );
    expect(order).toMatchObject({ status: "failed" });
    expect(order.message).toMatch(/marque/);
    expect(calls.some((c) => c.url.endsWith("/checkout"))).toBe(false);
  });

  it("explains a holder refused by the registry (missing SIREN)", async () => {
    const { impl, calls } = fakeFetch(
      purchaseRoutes({
        [`GET ${API}/order/cart/cart-1/checkout`]: () => ({
          status: 400,
          body: {
            class: "Client::BadRequest",
            message:
              "Owner contact is not eligible: companyNationalIdentificationNumber is required",
          },
        }),
      }),
    );
    const order = await new OvhProvider(CREDS, impl).register(
      "boulangerie-dupont.fr",
      { email: "a@b.c" },
      { expectedPrice: 7.79 },
    );
    expect(order.status).toBe("failed");
    expect(order.message).toMatch(/SIREN/);
    expect(calls.some((c) => c.method === "POST" && c.url.endsWith("/checkout"))).toBe(false);
  });
});

describe("OvhProvider: order follow-up and domains", () => {
  it("follows the OVH order, then enables automatic renewal once registered", async () => {
    let domainVisible = false;
    const { impl, calls } = fakeFetch({
      [`GET ${API}/domain/dupont.fr/serviceInfos`]: ok({
        status: "ok",
        expiration: "2027-12-01",
        renew: { automatic: false, period: 1 },
      }),
      [`PUT ${API}/domain/dupont.fr/serviceInfos`]: ok(null),
      [`GET ${API}/domain/dupont.fr`]: () =>
        domainVisible
          ? { status: 200, body: { domain: "dupont.fr", nameServerType: "hosted" } }
          : notFound({} as Call, 0),
      [`GET ${API}/me/order/123/status`]: (_c, n) => ({
        status: 200,
        body: ["notPaid", "documentsRequested", "delivering"][n - 1] ?? "delivered",
      }),
    });
    const p = new OvhProvider(CREDS, impl);
    const id = orderIdFor("dupont.fr", 123);
    expect(await p.getOrder(id)).toMatchObject({
      status: "pending",
      message: expect.stringMatching(/non payée/),
    });
    expect((await p.getOrder(id)).message).toMatch(/justificatifs/);
    expect((await p.getOrder(id)).status).toBe("pending");
    domainVisible = true;
    const done = await p.getOrder(id);
    expect(done).toMatchObject({ status: "registered", expiresAt: new Date("2027-12-01") });
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.body).toEqual({
      renew: { automatic: true, deleteAtExpiration: false, forced: false, period: 1 },
    });
  });

  it("marks a cancelled order as failed", async () => {
    const { impl } = fakeFetch({
      [`GET ${API}/domain/dupont.fr`]: notFound,
      [`GET ${API}/me/order/123/status`]: ok("cancelled"),
    });
    const order = await new OvhProvider(CREDS, impl).getOrder("dupont.fr#123");
    expect(order.status).toBe("failed");
    expect(order.message).toMatch(/annulée/);
  });

  it("getDomain reads expiry, renewal and whether the DNS is OVH's", async () => {
    const { impl } = fakeFetch({
      [`GET ${API}/domain/hosted.fr/serviceInfos`]: ok({
        status: "ok",
        expiration: "2027-03-01",
        renew: { automatic: true },
      }),
      [`GET ${API}/domain/hosted.fr`]: ok({ domain: "hosted.fr", nameServerType: "hosted" }),
      [`GET ${API}/domain/ext-ovh.fr/serviceInfos`]: ok({ status: "ok" }),
      [`GET ${API}/domain/ext-ovh.fr/nameServer/1`]: ok({ id: 1, host: "dns110.ovh.net" }),
      [`GET ${API}/domain/ext-ovh.fr/nameServer/2`]: ok({ id: 2, host: "ns110.ovh.net" }),
      [`GET ${API}/domain/ext-ovh.fr/nameServer`]: ok([1, 2]),
      [`GET ${API}/domain/ext-ovh.fr`]: ok({ domain: "ext-ovh.fr", nameServerType: "external" }),
      [`GET ${API}/domain/zone/ext-ovh.fr`]: ok({ name: "ext-ovh.fr" }),
      [`GET ${API}/domain/elsewhere.fr/serviceInfos`]: ok({ status: "expired" }),
      [`GET ${API}/domain/elsewhere.fr/nameServer/1`]: ok({ id: 1, host: "ns1.cloudflare.com" }),
      [`GET ${API}/domain/elsewhere.fr/nameServer`]: ok([1]),
      [`GET ${API}/domain/elsewhere.fr`]: ok({
        domain: "elsewhere.fr",
        nameServerType: "external",
      }),
      [`GET ${API}/domain/unknown.fr`]: notFound,
    });
    const p = new OvhProvider(CREDS, impl);
    expect(await p.getDomain("hosted.fr")).toEqual({
      fqdn: "hosted.fr",
      status: "active",
      expiresAt: new Date("2027-03-01"),
      usesProviderDns: true,
      autorenew: true,
      registryStatus: ["ok"],
    });
    expect((await p.getDomain("ext-ovh.fr"))?.usesProviderDns).toBe(true);
    expect(await p.getDomain("elsewhere.fr")).toMatchObject({
      status: "other",
      usesProviderDns: false,
      autorenew: false,
    });
    expect(await p.getDomain("unknown.fr")).toBeNull();
  });

  it("lists the domains of the account", async () => {
    const { impl } = fakeFetch({ [`GET ${API}/domain`]: ok(["auscii.fr", "dupont.fr"]) });
    expect(await new OvhProvider(CREDS, impl).listOwned()).toEqual(["auscii.fr", "dupont.fr"]);
  });
});

describe("OvhProvider: DNS zone", () => {
  /** A zone stored in memory behind the fake API, with OVH's default records of a new domain. */
  function zoneApi(
    initial: { fieldType: string; subDomain: string; target: string; ttl?: number }[],
  ) {
    let next = 1;
    const records = new Map(initial.map((r) => [next, { id: next++, ttl: 0, ...r }]));
    const { impl, calls } = fakeFetch({
      [`POST ${API}/domain/zone/dupont.fr/refresh`]: ok(null),
      [`DELETE ${API}/domain/zone/dupont.fr/record/`]: (c) => {
        records.delete(Number(c.url.split("/").pop()));
        return { status: 200, body: null };
      },
      [`GET ${API}/domain/zone/dupont.fr/record?`]: (c) => {
        const q = new URL(c.url).searchParams;
        const sub = q.get("subDomain");
        const type = q.get("fieldType");
        return {
          status: 200,
          body: [...records.values()]
            .filter((r) => (!type || r.fieldType === type) && (!sub || r.subDomain === sub))
            .map((r) => r.id),
        };
      },
      [`GET ${API}/domain/zone/dupont.fr/record/`]: (c) => ({
        status: 200,
        body: records.get(Number(c.url.split("/").pop())),
      }),
      [`POST ${API}/domain/zone/dupont.fr/record`]: (c) => {
        const r = {
          id: next++,
          ...(c.body as { fieldType: string; subDomain: string; target: string; ttl: number }),
        };
        records.set(r.id, r);
        return { status: 200, body: r };
      },
    });
    return { impl, calls, records };
  }

  const DEFAULT_ZONE = [
    { fieldType: "A", subDomain: "", target: "213.186.33.5" },
    { fieldType: "AAAA", subDomain: "", target: "2001:41d0:301::21" },
    { fieldType: "A", subDomain: "www", target: "213.186.33.5" },
    { fieldType: "TXT", subDomain: "www", target: '"3|welcome"' },
    { fieldType: "TXT", subDomain: "", target: '"1|www.dupont.fr"' },
    { fieldType: "MX", subDomain: "", target: "1 mx1.mail.ovh.net." },
    { fieldType: "TXT", subDomain: "", target: '"v=spf1 include:mx.ovh.com ~all"' },
  ];

  it("replaces OVH's default records on the apex and www, then refreshes once", async () => {
    const { impl, calls, records } = zoneApi(DEFAULT_ZONE);
    const p = new OvhProvider(CREDS, impl);
    expect(await p.deleteRecords("dupont.fr", "@", ["AAAA", "ALIAS", "CNAME"])).toEqual(["AAAA"]);
    await p.setRecords("dupont.fr", [
      { name: "@", type: "A", values: ["51.15.1.2"], ttl: 300 },
      { name: "www", type: "A", values: ["51.15.1.2"], ttl: 300 },
    ]);
    const left = [...records.values()].map(
      (r) => `${r.subDomain || "@"} ${r.fieldType} ${r.target}`,
    );
    expect(left.sort()).toEqual(
      [
        "@ A 51.15.1.2",
        "www A 51.15.1.2",
        "@ MX 1 mx1.mail.ovh.net.",
        '@ TXT "v=spf1 include:mx.ovh.com ~all"',
      ].sort(),
    );
    // One refresh for the deletion, one for setRecords.
    expect(calls.filter((c) => c.url.endsWith("/refresh"))).toHaveLength(2);
    const created = calls.find((c) => c.method === "POST" && c.url.endsWith("/record"));
    expect(created?.body).toEqual({ fieldType: "A", subDomain: "", target: "51.15.1.2", ttl: 300 });
  });

  it("is idempotent: identical records are left alone, without refresh", async () => {
    const { impl, calls } = zoneApi([
      { fieldType: "A", subDomain: "", target: "51.15.1.2", ttl: 300 },
      {
        fieldType: "TXT",
        subDomain: "send",
        target: '"v=spf1 include:amazonses.com ~all"',
        ttl: 300,
      },
    ]);
    const p = new OvhProvider(CREDS, impl);
    await p.setRecords("dupont.fr", [
      { name: "@", type: "A", values: ["51.15.1.2"], ttl: 300 },
      { name: "send", type: "TXT", values: ["v=spf1 include:amazonses.com ~all"], ttl: 300 },
    ]);
    expect(calls.some((c) => c.method !== "GET")).toBe(false);
    expect(await p.deleteRecords("dupont.fr", "www", ["CNAME", "AAAA"])).toEqual([]);
    expect(calls.some((c) => c.url.endsWith("/refresh"))).toBe(false);
  });

  it("replaces the whole MX rrset and sends TXT values unquoted", async () => {
    const { impl, calls, records } = zoneApi(DEFAULT_ZONE);
    const p = new OvhProvider(CREDS, impl);
    await p.setRecords("dupont.fr", [
      { name: "@", type: "MX", values: p.mailServers, ttl: 3600 },
      { name: "resend._domainkey", type: "TXT", values: ['"p=MIGf"'] },
    ]);
    const mx = [...records.values()].filter((r) => r.fieldType === "MX").map((r) => r.target);
    expect(mx.sort()).toEqual([...p.mailServers].sort());
    const txt = calls.find(
      (c) => c.method === "POST" && (c.body as { fieldType?: string })?.fieldType === "TXT",
    );
    expect(txt?.body).toMatchObject({ subDomain: "resend._domainkey", target: "p=MIGf", ttl: 300 });
  });

  it("refuses ALIAS, which OVH does not have", async () => {
    const { impl } = zoneApi([]);
    await expect(
      new OvhProvider(CREDS, impl).setRecords("dupont.fr", [
        { name: "@", type: "ALIAS", values: ["x.example."] },
      ]),
    ).rejects.toThrow(/ALIAS/);
  });
});

describe("OvhProvider: email redirection", () => {
  it("creates the redirection, keeps an identical one, replaces another destination", async () => {
    const existing = new Map<string, { id: string; from: string; to: string }>();
    let n = 0;
    const base = `${API}/email/domain/dupont.fr/redirection`;
    const { impl, calls } = fakeFetch({
      [`GET ${base}?`]: () => ({ status: 200, body: [...existing.keys()] }),
      [`GET ${base}/`]: (c) => ({ status: 200, body: existing.get(c.url.split("/").pop()!) }),
      [`DELETE ${base}/`]: (c) => {
        existing.delete(c.url.split("/").pop()!);
        return { status: 200, body: null };
      },
      [`POST ${base}`]: (c) => {
        const b = c.body as { from: string; to: string };
        const id = `r${++n}`;
        existing.set(id, { id, from: b.from, to: b.to });
        return { status: 200, body: { id: 1, action: "add" } };
      },
    });
    const p = new OvhProvider(CREDS, impl);
    await p.setMailForward("dupont.fr", "contact", "jean@gmail.com");
    expect(calls.at(-1)?.body).toEqual({
      from: "contact@dupont.fr",
      to: "jean@gmail.com",
      localCopy: false,
    });
    const before = calls.length;
    await p.setMailForward("dupont.fr", "contact", "jean@gmail.com");
    expect(calls.slice(before).every((c) => c.method === "GET")).toBe(true);
    await p.setMailForward("dupont.fr", "contact", "marie@gmail.com");
    expect([...existing.values()]).toEqual([
      { id: "r2", from: "contact@dupont.fr", to: "marie@gmail.com" },
    ]);
  });

  it("explains a domain without email service", async () => {
    const { impl } = fakeFetch({});
    await expect(
      new OvhProvider(CREDS, impl).setMailForward("dupont.fr", "contact", "jean@gmail.com"),
    ).rejects.toThrow(/service email/);
  });
});

describe("OvhProvider: credentials and errors", () => {
  it("needs the three keys", async () => {
    await expect(
      new OvhProvider({ applicationKey: "a", applicationSecret: "b" }).check("a.fr"),
    ).rejects.toBeInstanceOf(ProviderNotConfiguredError);
    await expect(new OvhProvider(null).listOwned()).rejects.toBeInstanceOf(
      ProviderNotConfiguredError,
    );
  });

  it("translates auth errors and identifies the account", async () => {
    const { impl } = fakeFetch({
      [`GET ${API}/me`]: ok({
        nichandle: "ab12345-ovh",
        organisation: "AUSCII",
        ovhSubsidiary: "FR",
      }),
      [`GET ${API}/domain`]: () => ({
        status: 403,
        body: { class: "Client::Forbidden", message: "This call has not been granted" },
      }),
    });
    const p = new OvhProvider(CREDS, impl);
    expect(await p.whoAmI()).toEqual({
      nichandle: "ab12345-ovh",
      organisation: "AUSCII",
      subsidiary: "FR",
    });
    const err = await p.listOwned().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(OvhError);
    expect((err as Error).message).toMatch(/droits/);
  });

  it("retries reads on 5xx", async () => {
    const { impl, calls } = fakeFetch({
      [`GET ${API}/domain`]: (_c, n) =>
        n < 3 ? { status: 502, body: {} } : { status: 200, body: [] },
    });
    expect(await new OvhProvider(CREDS, impl).listOwned()).toEqual([]);
    expect(calls).toHaveLength(3);
  });

  it("never sends nor leaks a secret pasted with an inner newline", async () => {
    const secret = "secret-0123456789abcdef";
    let fetched = false;
    const p = new OvhProvider({ ...CREDS, applicationSecret: ` ${secret}\nextra ` }, async () => {
      fetched = true;
      return new Response(String(OVH_TIME));
    });
    const err = await p.listOwned().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(OvhError);
    expect((err as Error).message).toMatch(/retour à la ligne/);
    expect((err as Error).message).not.toContain(secret);
    expect(fetched).toBe(false);
  });

  it("removes the secrets from an error message", async () => {
    const { impl } = fakeFetch({
      [`GET ${API}/domain`]: () => ({
        status: 400,
        body: { message: `bad key ${CREDS.consumerKey}` },
      }),
    });
    const err = await new OvhProvider(CREDS, impl).listOwned().catch((e: unknown) => e);
    expect((err as Error).message).not.toContain(CREDS.consumerKey);
  });
});

describe("protected domains", () => {
  it("matches the domain and its subdomains only", () => {
    expect(protectedDomainOf("auscii.com", DEFAULT_PROTECTED_DOMAINS)).toBe("auscii.com");
    expect(protectedDomainOf("Mail.AUSCII.com.", DEFAULT_PROTECTED_DOMAINS)).toBe("auscii.com");
    expect(protectedDomainOf("auscii.fr", DEFAULT_PROTECTED_DOMAINS)).toBeNull();
    expect(protectedDomainOf("notauscii.com", DEFAULT_PROTECTED_DOMAINS)).toBeNull();
    expect(protectedDomainOf("x.client.fr", ["client.fr", ""])).toBe("client.fr");
  });

  it("refuses any purchase, DNS write or email redirection on auscii.com, without calling OVH", async () => {
    const { impl, calls } = fakeFetch({});
    const p = new OvhProvider(CREDS, impl);
    await expect(
      p.register("auscii.com", { email: "a@b.c" }, { expectedPrice: 8 }),
    ).rejects.toBeInstanceOf(ProtectedDomainError);
    await expect(
      p.setRecords("auscii.com", [{ name: "@", type: "A", values: ["1.2.3.4"] }]),
    ).rejects.toThrow(/domaine protégé auscii\.com/);
    await expect(p.deleteRecords("auscii.com", "www", ["CNAME"])).rejects.toBeInstanceOf(
      ProtectedDomainError,
    );
    await expect(p.setMailForward("auscii.com", "contact", "x@y.z")).rejects.toBeInstanceOf(
      ProtectedDomainError,
    );
    expect(calls).toHaveLength(0);
  });

  it("follows the setting: other protected domains, and auscii.com only if listed", async () => {
    const { impl, calls } = fakeFetch({ [`GET ${API}/domain/zone/auscii.com/record?`]: ok([]) });
    const p = new OvhProvider(CREDS, impl, { protectedDomains: ["auscii.fr"] });
    await expect(
      p.setRecords("auscii.fr", [{ name: "x", type: "A", values: ["1.2.3.4"] }]),
    ).rejects.toBeInstanceOf(ProtectedDomainError);
    await p.deleteRecords("auscii.com", "www", ["CNAME"]);
    expect(calls).toHaveLength(1);
  });
});
