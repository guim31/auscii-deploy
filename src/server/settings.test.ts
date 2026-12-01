import { afterEach, describe, expect, it } from "vitest";
import { prisma } from "./db";
import { DEFAULT_SETTINGS, getSetting, getSettings, setSetting } from "./settings";

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("domainContact (renamed from gandiContact)", () => {
  afterEach(async () => {
    await prisma.appSetting.deleteMany({
      where: { key: { in: ["domainContact", "gandiContact"] } },
    });
  });

  it("reads the contact stored under the old key by an older version", async () => {
    await prisma.appSetting.create({
      data: {
        key: "gandiContact",
        value: { ...DEFAULT_SETTINGS.domainContact, organizationId: "org", email: "old@auscii.fr" },
      },
    });
    expect((await getSettings()).domainContact.email).toBe("old@auscii.fr");
    expect((await getSetting("domainContact")).email).toBe("old@auscii.fr");
  });

  it("prefers the new key once saved, and fills missing fields with the defaults", async () => {
    await prisma.appSetting.create({
      data: { key: "gandiContact", value: { email: "old@auscii.fr" } },
    });
    await setSetting("domainContact", {
      ...DEFAULT_SETTINGS.domainContact,
      email: "new@auscii.fr",
    });
    expect((await getSettings()).domainContact.email).toBe("new@auscii.fr");
    await prisma.appSetting.deleteMany({ where: { key: "domainContact" } });
    expect((await getSettings()).domainContact).toMatchObject({
      email: "old@auscii.fr",
      country: "FR",
    });
  });
});
