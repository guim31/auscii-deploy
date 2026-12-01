import { describe, expect, it, vi } from "vitest";
import type { Domain } from "@prisma/client";

const update = vi.fn(async () => ({}));
vi.mock("../../db", () => ({
  prisma: { domain: { update: (...a: unknown[]) => update(...(a as [])) } },
}));

import { configureMailAlias, GANDI_MX } from "./mail";
import type { Providers } from "../../providers";

function domain(over: Partial<Domain> = {}): Domain {
  return {
    id: "d1",
    fqdn: "dupont.fr",
    owned: false,
    orderId: "o1",
    mailAlias: "contact",
    mailAliasTo: "jean@gmail.com",
    ...over,
  } as Domain;
}

function providers(over: Record<string, unknown> = {}) {
  const domain = {
    setRecords: vi.fn(async () => {}),
    setMailForward: vi.fn(async () => {}),
    getDomain: vi.fn(async () => ({ fqdn: "dupont.fr" })),
    ...over,
  };
  return { p: { domain } as unknown as Providers, domain };
}

describe("configureMailAlias", () => {
  it("does nothing without an alias", async () => {
    const { p, domain: d } = providers();
    expect(await configureMailAlias(domain({ mailAlias: null }), p)).toEqual({ status: "none" });
    expect(d.setMailForward).not.toHaveBeenCalled();
  });

  it("points a bought domain at Gandi's mail servers, then creates the forward", async () => {
    const { p, domain: d } = providers();
    const res = await configureMailAlias(domain(), p);
    expect(res).toMatchObject({ status: "active", address: "contact@dupont.fr" });
    expect(d.setRecords).toHaveBeenCalledWith("dupont.fr", [
      { name: "@", type: "MX", values: GANDI_MX, ttl: 10800 },
    ]);
    expect(d.setMailForward).toHaveBeenCalledWith("dupont.fr", "contact", "jean@gmail.com");
  });

  it("never touches the mail servers of a domain the client already had", async () => {
    const { p, domain: d } = providers();
    await configureMailAlias(domain({ owned: true, orderId: null }), p);
    expect(d.setRecords).not.toHaveBeenCalled();
    expect(d.setMailForward).toHaveBeenCalled();
  });

  it("stores a refusal instead of throwing", async () => {
    const { p } = providers({
      setMailForward: vi.fn(async () => {
        throw new Error("Conflit chez Gandi");
      }),
    });
    const res = await configureMailAlias(domain(), p);
    expect(res).toMatchObject({ status: "failed", error: "Conflit chez Gandi" });
    expect(update).toHaveBeenLastCalledWith({
      where: { id: "d1" },
      data: { mailAliasStatus: "failed", mailAliasError: "Conflit chez Gandi" },
    });
  });

  it("refuses an existing domain that is not in the Gandi account", async () => {
    const { p } = providers({ getDomain: vi.fn(async () => null) });
    const res = await configureMailAlias(domain({ owned: true, orderId: null }), p);
    expect(res.status).toBe("failed");
  });
});
