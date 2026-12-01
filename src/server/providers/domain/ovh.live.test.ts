/**
 * Optional check against the real OVH API, enabled by TEST_OVH_APPLICATION_KEY,
 * TEST_OVH_APPLICATION_SECRET and TEST_OVH_CONSUMER_KEY. Never buys anything:
 * the availability check only creates an unassigned cart, which expires after
 * a day and costs nothing.
 */
import { describe, expect, it } from "vitest";
import { OvhProvider } from "./ovh";

const applicationKey = process.env.TEST_OVH_APPLICATION_KEY;
const applicationSecret = process.env.TEST_OVH_APPLICATION_SECRET;
const consumerKey = process.env.TEST_OVH_CONSUMER_KEY;

describe.skipIf(!applicationKey || !applicationSecret || !consumerKey)(
  "OVH live (read-only)",
  () => {
    const p = new OvhProvider({
      applicationKey: applicationKey!,
      applicationSecret: applicationSecret!,
      consumerKey: consumerKey!,
    });

    it("identifies the account", async () => {
      const me = await p.whoAmI();
      expect(me.nichandle).toMatch(/-ovh$/);
    });

    it("checks a taken and a free domain", async () => {
      expect((await p.check("google.fr")).available).toBe(false);
      const free = await p.check(`auscii-test-${Date.now().toString(36)}.fr`);
      expect(free.available).toBe(true);
      expect(free.price).toBeGreaterThan(0);
      expect(free.priceBeforeTaxes).toBeLessThan(free.price!);
    });

    it("lists owned domains and reads one", async () => {
      const owned = await p.listOwned();
      expect(Array.isArray(owned)).toBe(true);
      if (owned[0]) {
        const d = await p.getDomain(owned[0]);
        expect(d?.fqdn).toBe(owned[0]);
        expect(["active", "pending", "other"]).toContain(d?.status);
      }
      expect(await p.getDomain(`auscii-test-${Date.now().toString(36)}.fr`)).toBeNull();
    });
  },
);
