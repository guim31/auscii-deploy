import type { Domain } from "@prisma/client";
import { prisma } from "../../db";
import type { Providers } from "../../providers";
import { ProviderNotConfiguredError } from "../../providers/types";

/** Gandi's mail servers: needed for the domain to receive the forwarded email. */
export const GANDI_MX = ["10 spool.mail.gandi.net.", "50 fb.mail.gandi.net."];

export type MailAliasResult =
  | { status: "none" }
  | { status: "active"; address: string; destination: string }
  | { status: "failed"; address: string; error: string };

/**
 * Creates the contact address chosen at step 1 (e.g. contact@client.fr),
 * forwarding to the client's usual address. Never throws: a failure is stored
 * on the domain and shown on the site page, with a retry button. The site
 * itself does not depend on it (form messages go straight to the usual
 * address).
 */
export async function configureMailAlias(
  domain: Domain,
  providers: Providers,
): Promise<MailAliasResult> {
  if (!domain.mailAlias || !domain.mailAliasTo) return { status: "none" };
  const address = `${domain.mailAlias}@${domain.fqdn}`;
  const fail = async (error: string): Promise<MailAliasResult> => {
    await prisma.domain.update({
      where: { id: domain.id },
      data: { mailAliasStatus: "failed", mailAliasError: error },
    });
    return { status: "failed", address, error };
  };
  try {
    if (domain.owned && !domain.orderId) {
      const info = await providers.domain.getDomain(domain.fqdn);
      if (!info)
        return fail(
          `${domain.fqdn} n'est pas dans le compte Gandi de l'agence : créez l'adresse chez son fournisseur actuel.`,
        );
    } else {
      // A domain bought by the tool has no other email service: point it at Gandi's.
      await providers.domain.setRecords(domain.fqdn, [
        { name: "@", type: "MX", values: GANDI_MX, ttl: 10800 },
      ]);
    }
    await providers.domain.setMailForward(domain.fqdn, domain.mailAlias, domain.mailAliasTo);
  } catch (err) {
    if (err instanceof ProviderNotConfiguredError)
      return fail("Gandi n'est pas connecté : l'adresse doit être créée à la main.");
    return fail(err instanceof Error ? err.message : "Erreur inattendue");
  }
  await prisma.domain.update({
    where: { id: domain.id },
    data: { mailAliasStatus: "active", mailAliasError: null },
  });
  return { status: "active", address, destination: domain.mailAliasTo };
}
