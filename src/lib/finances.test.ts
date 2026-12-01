import { describe, expect, it } from "vitest";
import { computeFinances, type FinanceSite } from "./finances";

function site(id: string, over: Partial<FinanceSite> = {}): FinanceSite {
  return {
    id,
    clientName: id,
    domain: `${id}.fr`,
    status: "live",
    serverId: "s1",
    monthlyFee: 30,
    domainYearly: 12,
    ...over,
  };
}

describe("computeFinances", () => {
  const servers = [
    { id: "s1", name: "a", status: "ready", monthlyPrice: 8 },
    { id: "s2", name: "b", status: "ready", monthlyPrice: 10 },
    { id: "s3", name: "old", status: "retired", monthlyPrice: 99 },
  ];

  it("adds servers, domains and subscriptions, and compares them to the fees", () => {
    const f = computeFinances({
      sites: [site("a"), site("b"), site("c", { serverId: "s2", monthlyFee: 40 })],
      servers,
      expenses: [
        { id: "e1", label: "Claude", amount: 18, period: "monthly" },
        { id: "e2", label: "Assurance", amount: 120, period: "yearly" },
      ],
    });
    expect(f.revenue).toBe(100);
    // 8 + 10 (retired server ignored), 3 domains at 1 €/month, 18 + 10 of subscriptions.
    expect(f.costs).toEqual({ servers: 18, domains: 3, expenses: 28, total: 49 });
    expect(f.balance).toBe(51);
    const a = f.sites.find((s) => s.id === "a")!;
    expect(a.serverShare).toBe(4);
    expect(a.cost).toBe(4 + 1 + 9.33);
    expect(f.breakEvenSites).toBe(2);
  });

  it("flags sites with no fee and leaves their margin unknown", () => {
    const f = computeFinances({
      sites: [site("a", { monthlyFee: null }), site("b"), site("draft", { status: "draft" })],
      servers: servers.slice(0, 1),
      expenses: [],
    });
    expect(f.missingFees).toBe(1);
    expect(f.sites).toHaveLength(2);
    expect(f.sites.find((s) => s.id === "a")!.margin).toBeNull();
    expect(f.averageFee).toBe(30);
  });

  it("counts an empty server as a cost with no site to carry it", () => {
    const f = computeFinances({ sites: [], servers, expenses: [] });
    expect(f.costs.total).toBe(18);
    expect(f.balance).toBe(-18);
    expect(f.breakEvenSites).toBeNull();
  });
});
