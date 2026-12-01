import { requireAdmin } from "@/server/session";
import { prisma } from "@/server/db";
import { PageHeader } from "@/components/app/page-header";
import { IntegrationsForm, type IntegrationState } from "@/components/settings/integrations-form";
import { INTEGRATIONS } from "@/server/providers";
import { getSettings } from "@/server/settings";
import { SshKeysCard } from "@/components/settings/ssh-keys-card";
import { defaultSender } from "@/server/providers/mail/resend";
import { decryptJson } from "@/server/crypto";
import { env } from "@/server/env";
import { PUBLIC_INTEGRATION_FIELDS } from "@/lib/integration-fields";

export const dynamic = "force-dynamic";

export default async function IntegrationsPage() {
  await requireAdmin();
  const rows = await prisma.integration.findMany();
  const settings = await getSettings();
  const state: IntegrationState[] = INTEGRATIONS.filter((n) => n !== "ssh").map((name) => {
    const row = rows.find((r) => r.provider === name);
    const creds = row
      ? decryptJson<Record<string, string>>(row.encrypted, env().APP_ENCRYPTION_KEY)
      : {};
    // Public fields come back with their value; secrets only as "saved".
    const saved: Record<string, string | true> = {};
    for (const [k, v] of Object.entries(creds))
      saved[k] = PUBLIC_INTEGRATION_FIELDS[name]?.includes(k) ? v : true;
    return {
      name,
      configured: Boolean(row),
      saved,
      updatedAt: row?.updatedAt.toISOString() ?? null,
      lastTestAt: row?.lastTestAt?.toISOString() ?? null,
      lastTestOk: row?.lastTestOk ?? null,
    };
  });
  return (
    <>
      <PageHeader
        title="Services connectés"
        description="Les services extérieurs utilisés par l'outil. Les clés secrètes sont stockées chiffrées et ne s'affichent plus une fois enregistrées : pour en changer une, saisissez seulement la nouvelle, les autres sont conservées."
      />
      <div className="mb-4">
        <SshKeysCard publicKey={settings.sshPublicKey} />
      </div>
      <IntegrationsForm
        state={state}
        mail={{
          techDomain: settings.techDomain,
          defaultSender: defaultSender(settings.agencyName, settings.techDomain),
        }}
      />
    </>
  );
}
