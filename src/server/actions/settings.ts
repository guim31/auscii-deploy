"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "../db";
import { env } from "../env";
import { decryptJson, encryptJson } from "../crypto";
import { mergeIntegration, type IntegrationUpdate } from "@/lib/integration-fields";
import { getCurrentUser } from "../session";
import { audit } from "../audit";
import { getSettings, setSetting, type Settings } from "../settings";
import { INTEGRATIONS, type DnsRecord, type IntegrationName } from "../providers";
import type { SendingDomainStatus } from "../providers/mail/resend";
import { resetDemo, seedDemo } from "../demo/seed";
import { enqueue, QUEUES } from "../jobs/boss";
import { collectAllMetrics } from "../jobs/maintenance";
import { createUserWithPassword } from "../users";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function admin(): Promise<{ id: string; email: string } | null> {
  const user = await getCurrentUser();
  return user?.role === "admin" ? user : null;
}

export async function toggleDemoAction(on: boolean): Promise<{ error?: string }> {
  if (!(await admin())) return { error: "Action réservée aux administrateurs." };
  if (env().DEMO_MODE && !on)
    return {
      error:
        "Le mode démo est imposé par la configuration du serveur (DEMO_MODE) et ne peut pas être désactivé ici.",
    };
  await setSetting("demoMode", on);
  if (on) await seedDemo();
  revalidatePath("/", "layout");
  return {};
}

export async function resetDemoAction(): Promise<Result> {
  const user = await admin();
  if (!user) return { ok: false, error: "Action réservée aux administrateurs." };
  await resetDemo();
  await audit(user, "demo.reset");
  revalidatePath("/", "layout");
  return { ok: true };
}

const integrationSchema = z.object({
  set: z.record(z.string(), z.string().max(20_000)),
  clear: z.array(z.string()).max(20),
});

export async function saveIntegrationAction(
  provider: IntegrationName,
  update: IntegrationUpdate,
): Promise<Result> {
  const user = await admin();
  if (!user) return { ok: false, error: "Action réservée aux administrateurs." };
  if (!INTEGRATIONS.includes(provider)) return { ok: false, error: "Service inconnu" };
  const parsed = integrationSchema.safeParse(update);
  if (!parsed.success) return { ok: false, error: "Certains champs sont invalides." };
  const row = await prisma.integration.findUnique({ where: { provider } });
  const saved = row
    ? decryptJson<Record<string, string>>(row.encrypted, env().APP_ENCRYPTION_KEY)
    : {};
  const merged = mergeIntegration(saved, parsed.data);
  if (Object.keys(merged).length === 0)
    return { ok: false, error: "Remplissez au moins un champ avant d'enregistrer." };
  const changed = JSON.stringify(merged) !== JSON.stringify(saved);
  if (!changed) return { ok: true };
  const encrypted = encryptJson(merged, env().APP_ENCRYPTION_KEY);
  await prisma.integration.upsert({
    where: { provider },
    create: { provider, encrypted },
    update: { encrypted, lastTestAt: null, lastTestOk: null },
  });
  await audit(user, "integration.save", { target: provider });
  revalidatePath("/settings/integrations");
  return { ok: true };
}

/** Forgets every saved key of a service. */
export async function disconnectIntegrationAction(provider: IntegrationName): Promise<Result> {
  const user = await admin();
  if (!user) return { ok: false, error: "Action réservée aux administrateurs." };
  if (!INTEGRATIONS.includes(provider) || provider === "ssh")
    return { ok: false, error: "Service inconnu" };
  await prisma.integration.deleteMany({ where: { provider } });
  await audit(user, "integration.disconnect", { target: provider });
  revalidatePath("/settings/integrations");
  return { ok: true };
}

export async function testIntegrationAction(
  provider: IntegrationName,
): Promise<Result<{ message: string }>> {
  const user = await admin();
  if (!user) return { ok: false, error: "Action réservée aux administrateurs." };
  const settings = await getSettings();
  const row = await prisma.integration.findUnique({ where: { provider } });
  if (!row) return { ok: false, error: "Enregistrez d'abord les informations de connexion." };
  if (settings.demoMode) {
    await prisma.integration.update({
      where: { provider },
      data: { lastTestAt: new Date(), lastTestOk: true },
    });
    revalidatePath("/settings/integrations");
    return { ok: true, message: "Mode démo : test simulé, les informations sont enregistrées." };
  }
  let message: string;
  let ok = true;
  try {
    if (provider === "gandi") {
      const { loadCredentials } = await import("../providers");
      const { GandiProvider } = await import("../providers/domain/gandi");
      const creds = await loadCredentials("gandi");
      const me = await new GandiProvider(creds).whoAmI();
      const org = creds?.organizationId
        ? me.organizations.find((o) => o.id === creds.organizationId)
        : undefined;
      const orgs = me.organizations.map((o) => `${o.name ?? o.id} (${o.id})`).join(", ");
      if (creds?.organizationId && !org) {
        ok = false;
        message = `Jeton valide (${me.user}) mais l'organisation ${creds.organizationId} est introuvable. Organisations visibles : ${orgs || "aucune"}.`;
      } else {
        message = `Jeton valide (${me.user}). ${org ? `Organisation : ${org.name ?? org.id}.` : `Organisations visibles : ${orgs || "aucune"}.`}`;
      }
    } else if (provider === "github") {
      const { loadCredentials } = await import("../providers");
      const { GitHubProvider } = await import("../providers/git/github");
      const creds = await loadCredentials("github");
      const me = await new GitHubProvider(creds).whoAmI();
      message = `App « ${me.app} » installée sur ${me.org} : ${me.repos} dépôt(s) accessibles.`;
    } else if (provider === "scaleway") {
      const { loadCredentials } = await import("../providers");
      const { ScalewayProvider } = await import("../providers/cloud/scaleway");
      const creds = await loadCredentials("scaleway");
      const me = await new ScalewayProvider(creds).whoAmI(settings.defaultZone);
      message = `Clé valide : ${me.offers} modèle(s) de serveur disponibles en ${settings.defaultZone}. ${me.project ? `Projet : ${me.project}.` : (me.warning ?? "")}`;
    } else if (provider === "resend") {
      const { loadCredentials } = await import("../providers");
      const { ResendProvider } = await import("../providers/mail/resend");
      const creds = await loadCredentials("resend");
      const me = await new ResendProvider(creds).whoAmI();
      const tech = me.domains.find((d) => d.name.toLowerCase() === settings.techDomain);
      const list = me.domains.map((d) => `${d.name} (${DOMAIN_STATUS[d.status]})`).join(", ");
      if (!tech) {
        message = `Clé valide. Le domaine technique ${settings.techDomain} n'est pas déclaré chez Resend : utilisez « Configurer le domaine d'envoi ». Domaines : ${list || "aucun"}.`;
      } else if (tech.status !== "verified") {
        message = `Clé valide. Le domaine ${tech.name} est ${DOMAIN_STATUS[tech.status]} chez Resend : aucun email ne partira tant qu'il n'est pas vérifié.`;
      } else {
        message = `Clé valide. Domaine d'envoi ${tech.name} vérifié.`;
      }
    } else if (provider === "anthropic") {
      const { loadCredentials } = await import("../providers");
      const { AnthropicProvider } = await import("../providers/ai/anthropic");
      const creds = await loadCredentials("anthropic");
      const me = await new AnthropicProvider(creds).whoAmI();
      message = `Clé valide. Modèle : ${me.displayName} (${me.model})${me.contextWindow ? `, contexte ${Math.round(me.contextWindow / 1000)}k tokens` : ""}.`;
    } else {
      message =
        "Informations enregistrées. Le test de connexion n'est pas encore disponible pour ce service.";
    }
  } catch (err) {
    ok = false;
    message = err instanceof Error ? err.message : "Le test n'a pas pu aboutir.";
  }
  await prisma.integration.update({
    where: { provider },
    data: { lastTestAt: new Date(), lastTestOk: ok },
  });
  revalidatePath("/settings/integrations");
  return ok ? { ok: true, message } : { ok: false, error: message };
}

const DOMAIN_STATUS: Record<SendingDomainStatus, string> = {
  not_started: "non vérifié",
  pending: "en attente de vérification",
  verified: "vérifié",
  failed: "en échec",
  temporary_failure: "en échec temporaire",
};

export type SendingDomainView = {
  name: string;
  status: SendingDomainStatus;
  statusLabel: string;
  records: DnsRecord[];
  /** true when the records were written to LiveDNS, false when they must be created by hand. */
  dnsWritten: boolean;
};

/**
 * Declares the tech domain on Resend and writes the SPF/DKIM records through
 * LiveDNS when Gandi is configured. Idempotent; modifies the DNS zone, hence
 * admin-only with an audit entry.
 */
export async function setupSendingDomainAction(): Promise<Result<{ domain: SendingDomainView }>> {
  const user = await admin();
  if (!user) return { ok: false, error: "Action réservée aux administrateurs." };
  const settings = await getSettings();
  if (settings.demoMode) {
    return {
      ok: true,
      domain: {
        name: settings.techDomain,
        status: "verified",
        statusLabel: `${DOMAIN_STATUS.verified} (mode démo)`,
        records: [],
        dnsWritten: true,
      },
    };
  }
  try {
    const { loadCredentials } = await import("../providers");
    const { ResendProvider } = await import("../providers/mail/resend");
    const { GandiProvider } = await import("../providers/domain/gandi");
    const resend = new ResendProvider(await loadCredentials("resend"));
    let domain = await resend.ensureSendingDomain(settings.techDomain);
    const gandi = await loadCredentials("gandi");
    let dnsWritten = false;
    if (gandi?.apiKey && domain.records.length > 0) {
      await new GandiProvider(gandi).setRecords(settings.techDomain, domain.records);
      dnsWritten = true;
    }
    if (domain.status !== "verified") domain = await resend.verifyDomain(domain.id);
    await audit(user, "mail.sending_domain", {
      target: settings.techDomain,
      details: { status: domain.status, dnsWritten, records: domain.records.length },
    });
    revalidatePath("/settings/integrations");
    return {
      ok: true,
      domain: {
        name: domain.name,
        status: domain.status,
        statusLabel: DOMAIN_STATUS[domain.status],
        records: domain.records,
        dnsWritten,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "La configuration n'a pas pu aboutir.",
    };
  }
}

/** Sends a test email to the connected admin through the configured mail provider. */
export async function sendTestEmailAction(): Promise<Result<{ message: string }>> {
  const user = await admin();
  if (!user) return { ok: false, error: "Action réservée aux administrateurs." };
  const settings = await getSettings();
  try {
    const { getProviders } = await import("../providers");
    const { defaultSender } = await import("../providers/mail/resend");
    const providers = await getProviders();
    await providers.mail.send({
      to: user.email,
      from: providers.demo ? undefined : await senderFor(settings),
      subject: `[${settings.agencyName}] Email de test auscii-deploy`,
      text: `Cet email confirme que l'envoi depuis auscii-deploy fonctionne (expéditeur par défaut : ${defaultSender(settings.agencyName, settings.techDomain)}).`,
    });
    return {
      ok: true,
      message: providers.demo
        ? `Mode démo : aucun email réellement envoyé (destinataire prévu : ${user.email}).`
        : `Email envoyé à ${user.email}.`,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "L'email n'a pas pu être envoyé.",
    };
  }
}

async function senderFor(settings: Settings): Promise<string> {
  const { loadCredentials } = await import("../providers");
  const { defaultSender } = await import("../providers/mail/resend");
  const creds = await loadCredentials("resend");
  return creds?.from?.trim() || defaultSender(settings.agencyName, settings.techDomain);
}

const TOO_LONG = "trop long";
const PCT = "nombre entre 50 et 99 attendu";
const NUMBER = { error: "nombre attendu" };

const agencySchema = z.object({
  agencyName: z.string().min(1, "obligatoire").max(80, TOO_LONG),
  techDomain: z
    .string()
    .min(3, "trop court")
    .max(120, TOO_LONG)
    .regex(/^[a-z0-9.-]+$/, "lettres minuscules, chiffres, points et tirets uniquement"),
  previewSubdomain: z
    .string()
    .min(1, "obligatoire")
    .max(30, TOO_LONG)
    .regex(/^[a-z0-9-]+$/, "lettres minuscules, chiffres et tirets uniquement"),
  defaultOffer: z.string().min(1, "obligatoire").max(30, TOO_LONG),
  defaultZone: z.string().min(1, "obligatoire").max(30, TOO_LONG),
  alertEmail: z.string().email("adresse email invalide").or(z.literal("")),
  gandiOrganizationId: z.string().max(120, TOO_LONG),
  gandiEmail: z.string().email("adresse email invalide").or(z.literal("")),
  gandiOrgName: z.string().max(120, TOO_LONG),
  gandiGivenName: z.string().max(80, TOO_LONG),
  gandiFamilyName: z.string().max(80, TOO_LONG),
  gandiPhone: z
    .string()
    .regex(/^(\+\d{1,3}\.?\d{6,14})?$/, "format international attendu, ex. +33.612345678"),
  gandiStreet: z.string().max(200, TOO_LONG),
  gandiZip: z.string().max(20, TOO_LONG),
  gandiCity: z.string().max(80, TOO_LONG),
  gandiCountry: z.string().regex(/^[A-Za-z]{2}$/, "code à 2 lettres attendu, ex. FR"),
  diskUsedPctMax: z.coerce.number(NUMBER).min(50, PCT).max(99, PCT),
  ramUsedPctMax: z.coerce.number(NUMBER).min(50, PCT).max(99, PCT),
  loadPerVcpuMax: z.coerce
    .number(NUMBER)
    .min(0.2, "nombre entre 0,2 et 4 attendu")
    .max(4, "nombre entre 0,2 et 4 attendu"),
  sitesHardCap: z.coerce
    .number(NUMBER)
    .int("nombre entier attendu")
    .min(1, "nombre entre 1 et 1000 attendu")
    .max(1000, "nombre entre 1 et 1000 attendu"),
  warnPct: z.coerce
    .number(NUMBER)
    .min(30, "nombre entre 30 et 99 attendu")
    .max(99, "nombre entre 30 et 99 attendu"),
});

/** Field names as labelled in the agency form, for validation messages. */
const AGENCY_LABELS: Record<string, string> = {
  agencyName: "Nom de l'agence",
  techDomain: "Domaine technique",
  previewSubdomain: "Sous-domaine des aperçus privés",
  defaultOffer: "Offre Scaleway par défaut",
  defaultZone: "Zone Scaleway",
  alertEmail: "Email des alertes",
  gandiOrganizationId: "Organisation Gandi",
  gandiEmail: "Email de contact Gandi",
  gandiOrgName: "Raison sociale",
  gandiGivenName: "Prénom du contact",
  gandiFamilyName: "Nom du contact",
  gandiPhone: "Téléphone",
  gandiStreet: "Adresse",
  gandiZip: "Code postal",
  gandiCity: "Ville",
  gandiCountry: "Pays",
  diskUsedPctMax: "Espace disque max",
  ramUsedPctMax: "Mémoire max",
  loadPerVcpuMax: "Occupation max par processeur",
  sitesHardCap: "Nombre max de sites par serveur",
  warnPct: "Seuil d'alerte",
};

export async function saveAgencyAction(input: Record<string, string>): Promise<Result> {
  const user = await admin();
  if (!user) return { ok: false, error: "Action réservée aux administrateurs." };
  const parsed = agencySchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      error: parsed.error.issues
        .map((i) => `${AGENCY_LABELS[String(i.path[0])] ?? i.path.join(".")} : ${i.message}`)
        .join(" ; "),
    };
  const d = parsed.data;
  const current = await getSettings();
  await setSetting("agencyName", d.agencyName);
  await setSetting("alertEmail", d.alertEmail);
  await setSetting("techDomain", d.techDomain);
  await setSetting("previewSubdomain", d.previewSubdomain);
  await setSetting("defaultOffer", d.defaultOffer);
  await setSetting("defaultZone", d.defaultZone);
  await setSetting("gandiContact", {
    organizationId: d.gandiOrganizationId,
    email: d.gandiEmail,
    orgName: d.gandiOrgName,
    givenName: d.gandiGivenName,
    familyName: d.gandiFamilyName,
    phone: d.gandiPhone,
    street: d.gandiStreet,
    zip: d.gandiZip,
    city: d.gandiCity,
    country: d.gandiCountry.toUpperCase(),
  });
  const capacity: Settings["capacity"] = {
    ...current.capacity,
    diskUsedPctMax: d.diskUsedPctMax,
    ramUsedPctMax: d.ramUsedPctMax,
    loadPerVcpuMax: d.loadPerVcpuMax,
    sitesHardCap: d.sitesHardCap,
    warnPct: d.warnPct,
  };
  await setSetting("capacity", capacity);
  await audit(user, "settings.save");
  revalidatePath("/settings/agency");
  return { ok: true };
}

export async function orderServerAction(
  offerId: string,
  monthlyPrice: number | null,
): Promise<Result> {
  const user = await admin();
  if (!user) return { ok: false, error: "Seul un administrateur peut commander un serveur." };
  await audit(user, "server.order", {
    target: offerId,
    amount: monthlyPrice ?? undefined,
    currency: "EUR",
    details: { source: "settings" },
  });
  await enqueue(QUEUES.serverOrder, { offerId });
  revalidatePath("/servers");
  return { ok: true };
}

export async function refreshMetricsAction(): Promise<Result<{ count: number }>> {
  if (!(await getCurrentUser()))
    return { ok: false, error: "Votre session a expiré. Reconnectez-vous." };
  const count = await collectAllMetrics();
  revalidatePath("/servers");
  revalidatePath("/");
  return { ok: true, count };
}

export async function deleteServerAction(serverId: string, confirmName: string): Promise<Result> {
  const user = await admin();
  if (!user) return { ok: false, error: "Action réservée aux administrateurs." };
  const server = await prisma.server.findUnique({ where: { id: serverId } });
  if (!server) return { ok: false, error: "Serveur introuvable." };
  if (confirmName.trim() !== server.name)
    return { ok: false, error: "Le nom saisi ne correspond pas au nom du serveur." };
  const { requestServerDeletion } = await import("../jobs/steps/delete-server");
  try {
    await requestServerDeletion(serverId);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "La suppression n'a pas pu aboutir.",
    };
  }
  await audit(user, "server.delete", {
    target: server.name,
    amount: server.monthlyPrice ?? undefined,
    currency: "EUR",
    details: { provider: server.provider, providerId: server.providerId, ip: server.ip },
  });
  revalidatePath("/servers");
  revalidatePath("/");
  return { ok: true };
}

const userSchema = z.object({
  name: z.string().min(1).max(80),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  role: z.enum(["admin", "manager"]),
});

export async function createUserAction(input: Record<string, string>): Promise<Result> {
  const user = await admin();
  if (!user) return { ok: false, error: "Action réservée aux administrateurs." };
  const parsed = userSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      error:
        "Vérifiez les champs : nom obligatoire, email valide et mot de passe de 8 caractères minimum.",
    };
  const exists = await prisma.user.findUnique({
    where: { email: parsed.data.email.toLowerCase() },
  });
  if (exists) return { ok: false, error: "Un compte existe déjà avec cet email." };
  await createUserWithPassword(parsed.data);
  await audit(user, "user.create", { target: parsed.data.email });
  revalidatePath("/settings/users");
  return { ok: true };
}

export async function setUserRoleAction(
  userId: string,
  role: "admin" | "manager",
): Promise<Result> {
  const user = await admin();
  if (!user) return { ok: false, error: "Action réservée aux administrateurs." };
  if (userId === user.id)
    return { ok: false, error: "Vous ne pouvez pas modifier votre propre rôle." };
  await prisma.user.update({ where: { id: userId }, data: { role } });
  await audit(user, "user.setRole", { target: userId, details: { role } });
  revalidatePath("/settings/users");
  return { ok: true };
}

export async function deleteUserAction(userId: string): Promise<Result> {
  const user = await admin();
  if (!user) return { ok: false, error: "Action réservée aux administrateurs." };
  if (userId === user.id)
    return { ok: false, error: "Vous ne pouvez pas supprimer votre propre compte." };
  await prisma.user.delete({ where: { id: userId } });
  await audit(user, "user.delete", { target: userId });
  revalidatePath("/settings/users");
  return { ok: true };
}

// ---------- Servers registered by hand and SSH keys (phase 2) ----------

const existingServerSchema = z.object({
  name: z
    .string()
    .min(2, "Nom : 2 caractères minimum.")
    .max(40, "Nom : 40 caractères maximum.")
    .regex(/^[a-z0-9][a-z0-9-]*$/, "Nom : lettres minuscules, chiffres et tirets uniquement."),
  ip: z.string().regex(/^(\d{1,3}\.){3}\d{1,3}$|^[0-9a-f:]+$/i, "Adresse IP invalide."),
  sshPort: z.coerce
    .number({ error: "Port de connexion invalide (1 à 65535)." })
    .int("Port de connexion invalide (1 à 65535).")
    .min(1, "Port de connexion invalide (1 à 65535).")
    .max(65535, "Port de connexion invalide (1 à 65535).")
    .default(22),
  sshUser: z
    .string()
    .min(1, "Utilisateur de connexion obligatoire.")
    .max(32, "Utilisateur de connexion : 32 caractères maximum.")
    .default("deploy"),
  vcpus: z.coerce
    .number({ error: "Nombre de processeurs invalide (1 à 64)." })
    .int("Nombre de processeurs invalide (1 à 64).")
    .min(1, "Nombre de processeurs invalide (1 à 64).")
    .max(64, "Nombre de processeurs invalide (1 à 64).")
    .default(2),
  offer: z
    .string()
    .min(1, "Offre obligatoire.")
    .max(40, "Offre : 40 caractères maximum.")
    .default("manuel"),
});

export async function addExistingServerAction(
  input: Record<string, string>,
): Promise<Result<{ serverId: string }>> {
  const user = await admin();
  if (!user) return { ok: false, error: "Action réservée aux administrateurs." };
  const parsed = existingServerSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Certains champs sont invalides.",
    };
  const settings = await getSettings();
  if (!settings.demoMode && !settings.sshPublicKey) {
    return {
      ok: false,
      error: "Créez d'abord la clé d'accès aux serveurs (Paramètres > Services connectés).",
    };
  }
  const exists = await prisma.server.findUnique({ where: { name: parsed.data.name } });
  if (exists) return { ok: false, error: "Un serveur porte déjà ce nom." };
  const { registerExistingServer } = await import("../jobs/steps/register-server");
  const server = await registerExistingServer({ ...parsed.data, zone: settings.defaultZone });
  await audit(user, "server.register", { target: server.name, details: { ip: parsed.data.ip } });
  revalidatePath("/servers");
  return { ok: true, serverId: server.id };
}

export async function retestServerAction(serverId: string, forgetHostKey = false): Promise<Result> {
  const user = await admin();
  if (!user) return { ok: false, error: "Action réservée aux administrateurs." };
  const server = await prisma.server.findUnique({ where: { id: serverId } });
  if (!server) return { ok: false, error: "Serveur introuvable." };
  const { retestServer } = await import("../jobs/steps/register-server");
  await retestServer(serverId, forgetHostKey);
  await audit(user, "server.retest", { target: server.name, details: { forgetHostKey } });
  revalidatePath("/servers");
  return { ok: true };
}

export async function generateSshKeysAction(): Promise<
  Result<{ publicKey: string; fingerprint: string }>
> {
  const user = await admin();
  if (!user) return { ok: false, error: "Action réservée aux administrateurs." };
  const { generateSshKeyPair } = await import("../deploy/ssh-keys");
  const pair = generateSshKeyPair(`auscii-deploy ${new Date().toISOString().slice(0, 10)}`);
  const encrypted = encryptJson(
    { privateKey: pair.privateKey, publicKey: pair.publicKey },
    env().APP_ENCRYPTION_KEY,
  );
  await prisma.integration.upsert({
    where: { provider: "ssh" },
    create: { provider: "ssh", encrypted },
    update: { encrypted, lastTestAt: null, lastTestOk: null },
  });
  await setSetting("sshPublicKey", pair.publicKey);
  await audit(user, "ssh.generateKeys", { details: { fingerprint: pair.fingerprint } });
  revalidatePath("/settings/integrations");
  revalidatePath("/servers");
  return { ok: true, publicKey: pair.publicKey, fingerprint: pair.fingerprint };
}

export async function importSshKeyAction(
  privateKey: string,
): Promise<Result<{ publicKey: string; fingerprint: string }>> {
  const user = await admin();
  if (!user) return { ok: false, error: "Action réservée aux administrateurs." };
  const { inspectPrivateKey } = await import("../deploy/ssh-keys");
  let info: { publicKey: string; fingerprint: string };
  try {
    info = inspectPrivateKey(privateKey.trim() + "\n");
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Clé illisible : collez la clé privée complète, au format OpenSSH.",
    };
  }
  const encrypted = encryptJson(
    { privateKey: privateKey.trim() + "\n", publicKey: info.publicKey },
    env().APP_ENCRYPTION_KEY,
  );
  await prisma.integration.upsert({
    where: { provider: "ssh" },
    create: { provider: "ssh", encrypted },
    update: { encrypted, lastTestAt: null, lastTestOk: null },
  });
  await setSetting("sshPublicKey", info.publicKey);
  await audit(user, "ssh.importKey", { details: { fingerprint: info.fingerprint } });
  revalidatePath("/settings/integrations");
  revalidatePath("/servers");
  return { ok: true, ...info };
}

/** Script to run as root on a fresh Debian 12 server before adding it to the tool. */
export async function bootstrapScriptAction(): Promise<Result<{ script: string; ready: boolean }>> {
  if (!(await getCurrentUser()))
    return { ok: false, error: "Votre session a expiré. Reconnectez-vous." };
  const settings = await getSettings();
  const { bootstrapScript } = await import("../deploy/bootstrap");
  const script = bootstrapScript({
    sshPublicKey: settings.sshPublicKey || "ssh-ed25519 CLE-PUBLIQUE-A-GENERER auscii-deploy",
    acmeEmail: settings.gandiContact.email || `admin@${settings.techDomain}`,
  });
  return { ok: true, script, ready: Boolean(settings.sshPublicKey) };
}
