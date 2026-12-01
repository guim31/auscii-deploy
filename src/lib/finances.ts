/**
 * Monthly economics of the hosting activity, all amounts in euros excl. VAT.
 * Pure: the finances page and the tests feed it plain data.
 */

export type FinanceSite = {
  id: string;
  clientName: string;
  domain: string | null;
  status: string;
  serverId: string | null;
  /** What the client pays per month, null when not entered yet. */
  monthlyFee: number | null;
  /** Yearly price of the domain name when the agency pays it, else null. */
  domainYearly: number | null;
};

export type FinanceServer = {
  id: string;
  name: string;
  status: string;
  monthlyPrice: number | null;
};

export type FinanceExpense = {
  id: string;
  label: string;
  amount: number;
  period: "monthly" | "yearly";
};

export type SiteEconomics = FinanceSite & {
  /** Part of the hosting server's price carried by this site. */
  serverShare: number;
  domainMonthly: number;
  /** Part of the other subscriptions, spread evenly over hosted sites. */
  expensesShare: number;
  cost: number;
  /** Fee minus cost; null while the fee is unknown. */
  margin: number | null;
};

export type Finances = {
  revenue: number;
  costs: { servers: number; domains: number; expenses: number; total: number };
  balance: number;
  sites: SiteEconomics[];
  /** Sites hosted but with no fee entered: the balance under-estimates revenue. */
  missingFees: number;
  /** Average fee of the sites that have one, null when none has. */
  averageFee: number | null;
  /** Number of paying sites needed to cover all costs at the average fee. */
  breakEvenSites: number | null;
};

/** Site states that occupy a server and are (or are about to be) billed. */
const HOSTED = new Set(["ready", "preview", "live"]);

const round = (n: number) => Math.round(n * 100) / 100;

export function monthlyAmount(e: Pick<FinanceExpense, "amount" | "period">): number {
  return e.period === "yearly" ? e.amount / 12 : e.amount;
}

export function computeFinances(input: {
  sites: FinanceSite[];
  servers: FinanceServer[];
  expenses: FinanceExpense[];
}): Finances {
  const hosted = input.sites.filter((s) => HOSTED.has(s.status));
  const servers = input.servers.filter((s) => s.status !== "retired");

  const perServer = new Map<string, number>();
  for (const s of hosted)
    if (s.serverId) perServer.set(s.serverId, (perServer.get(s.serverId) ?? 0) + 1);

  const serversCost = servers.reduce((n, s) => n + (s.monthlyPrice ?? 0), 0);
  const domainsCost = hosted.reduce((n, s) => n + (s.domainYearly ?? 0) / 12, 0);
  const expensesCost = input.expenses.reduce((n, e) => n + monthlyAmount(e), 0);
  const total = serversCost + domainsCost + expensesCost;

  const sites: SiteEconomics[] = hosted.map((s) => {
    const server = servers.find((x) => x.id === s.serverId);
    const serverShare = server ? (server.monthlyPrice ?? 0) / (perServer.get(server.id) ?? 1) : 0;
    const domainMonthly = (s.domainYearly ?? 0) / 12;
    const expensesShare = hosted.length ? expensesCost / hosted.length : 0;
    const cost = serverShare + domainMonthly + expensesShare;
    return {
      ...s,
      serverShare: round(serverShare),
      domainMonthly: round(domainMonthly),
      expensesShare: round(expensesShare),
      cost: round(cost),
      margin: s.monthlyFee === null ? null : round(s.monthlyFee - cost),
    };
  });

  const fees = hosted.map((s) => s.monthlyFee).filter((f): f is number => f !== null);
  const revenue = fees.reduce((n, f) => n + f, 0);
  const averageFee = fees.length ? revenue / fees.length : null;

  return {
    revenue: round(revenue),
    costs: {
      servers: round(serversCost),
      domains: round(domainsCost),
      expenses: round(expensesCost),
      total: round(total),
    },
    balance: round(revenue - total),
    sites,
    missingFees: hosted.length - fees.length,
    averageFee: averageFee === null ? null : round(averageFee),
    breakEvenSites: averageFee ? Math.ceil(total / averageFee) : null,
  };
}
