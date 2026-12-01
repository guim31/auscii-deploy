import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "../db";
import { randomToken } from "../crypto";
import { getMockProviders } from "../providers";
import { DEFAULT_SETTINGS, previewHostFor } from "../settings";
import { releaseDir, screenshotsDir } from "../releases/paths";
import { analyzeSite } from "../releases/analyze";
import { FORMS_ENDPOINT } from "../releases/analyze";
import type { ServerMetrics } from "../providers/types";

type DemoTheme = {
  /** Main brand colour of the fictitious client. */
  color: string;
  /** Page background and text colours. */
  bg: string;
  ink: string;
  /** Hero background (any CSS background). */
  hero: string;
  heroInk: string;
  /** Accent used on buttons in the hero. */
  accent: string;
  accentInk: string;
  font: string;
  headingFont: string;
};

type DemoSite = {
  clientName: string;
  slug: string;
  domain: string;
  tagline: string;
  intro: string;
  features: [string, string][];
  quote: string;
  theme: DemoTheme;
  formsEmail: string;
  /** Monthly subscription paid by the client (euros excl. VAT). */
  monthlyFee: number;
  daysAgo: number;
  status: "live" | "preview";
  server: 0 | 1;
};

const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

// Demo slugs carry a "demo-" prefix: slugs are unique across modes, a real client
// called "Garage Roux" must get "garage-roux", not "garage-roux-2".
const DEMO_SITES: DemoSite[] = [
  {
    clientName: "Boulangerie Dupont",
    slug: "demo-boulangerie-dupont",
    domain: "boulangerie-dupont.fr",
    tagline: "Pain au levain, viennoiseries maison, depuis 1987.",
    intro: "Chaque matin dès 6 h, nos fournées sortent du four à bois, rue de la République.",
    features: [
      ["Pains au levain", "Farines bio du Gers, fermentation lente de 24 heures."],
      ["Viennoiseries", "Beurre AOP, feuilletage fait main chaque nuit."],
      ["Commandes", "Pièces montées et buffets sur réservation, 48 h à l'avance."],
    ],
    quote: "« Le meilleur pain de campagne d'Auch, et un accueil toujours souriant. »",
    theme: {
      color: "#7c2d12",
      bg: "#fffaf2",
      ink: "#3b2416",
      hero: "radial-gradient(circle at 85% 30%, #f4c98b 0 18%, transparent 19%), linear-gradient(135deg, #fbe7c6, #f6d3a0)",
      heroInk: "#3b2416",
      accent: "#7c2d12",
      accentInk: "#fff",
      font: SANS,
      headingFont: SERIF,
    },
    formsEmail: "contact@boulangerie-dupont.fr",
    monthlyFee: 29,
    daysAgo: 42,
    status: "live",
    server: 0,
  },
  {
    clientName: "Cabinet Martin Avocats",
    slug: "demo-cabinet-martin",
    domain: "cabinet-martin-avocats.fr",
    tagline: "Droit des affaires et droit du travail à Toulouse.",
    intro: "Une équipe de quatre avocats au service des entreprises et de leurs dirigeants.",
    features: [
      ["Droit des affaires", "Création de société, contrats, cessions et levées de fonds."],
      ["Droit du travail", "Conseil aux employeurs, contentieux prud'homal, ruptures."],
      ["Premier rendez-vous", "Une heure d'échange pour évaluer votre situation."],
    ],
    quote: "« Des conseils clairs, rapides et toujours adaptés à notre PME. »",
    theme: {
      color: "#1e3a8a",
      bg: "#ffffff",
      ink: "#1f2937",
      hero: "linear-gradient(120deg, #0f1f4d 0%, #1e3a8a 60%, #2c4fb3 100%)",
      heroInk: "#ffffff",
      accent: "#c8a24a",
      accentInk: "#0f1f4d",
      font: SANS,
      headingFont: SERIF,
    },
    formsEmail: "accueil@cabinet-martin.fr",
    monthlyFee: 49,
    daysAgo: 18,
    status: "live",
    server: 0,
  },
  {
    clientName: "Studio Lumen Photo",
    slug: "demo-studio-lumen",
    domain: "studio-lumen.com",
    tagline: "Portraits, mariages et reportages d'entreprise.",
    intro: "Une lumière naturelle, des images sincères, en studio ou sur le lieu de votre choix.",
    features: [
      ["Portraits", "Séances individuelles, familles et portraits professionnels."],
      ["Mariages", "Reportage complet, de la préparation à la soirée."],
      ["Entreprises", "Photos d'équipe, de locaux et d'événements."],
    ],
    quote: "« Des photos de mariage qui nous font encore pleurer de joie. »",
    theme: {
      color: "#a855f7",
      bg: "#141018",
      ink: "#ece6f2",
      hero: "radial-gradient(circle at 75% 40%, #7e22ce 0, transparent 45%), radial-gradient(circle at 20% 80%, #db2777 0, transparent 35%), #141018",
      heroInk: "#ffffff",
      accent: "#f5d0fe",
      accentInk: "#3b0764",
      font: SANS,
      headingFont: SANS,
    },
    formsEmail: "hello@studio-lumen.com",
    monthlyFee: 39,
    daysAgo: 6,
    status: "live",
    server: 1,
  },
  {
    clientName: "Garage Roux",
    slug: "demo-garage-roux",
    domain: "garage-roux.fr",
    tagline: "Entretien et réparation toutes marques.",
    intro: "Votre garage de confiance depuis trois générations, devis gratuit sous 24 heures.",
    features: [
      ["Entretien", "Vidange, freins, pneus, climatisation, toutes marques."],
      ["Diagnostic", "Valise électronique et contrôle complet avant le contrôle technique."],
      ["Véhicule de prêt", "Une voiture vous attend pendant l'intervention."],
    ],
    quote: "« Honnêtes, rapides et des prix qui tiennent la route. »",
    theme: {
      color: "#166534",
      bg: "#ffffff",
      ink: "#1c1917",
      hero: "repeating-linear-gradient(135deg, #166534 0 40px, #15803d 40px 80px)",
      heroInk: "#ffffff",
      accent: "#facc15",
      accentInk: "#1c1917",
      font: SANS,
      headingFont: SANS,
    },
    formsEmail: "garage.roux@example.com",
    monthlyFee: 29,
    daysAgo: 1,
    status: "preview",
    server: 1,
  },
];

// Links stay relative so the pages render the same in the in-app preview and online.
function page(site: DemoSite, title: string, body: string): string {
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · ${site.clientName}</title>
<meta name="description" content="${site.tagline}">
<link rel="stylesheet" href="style.css">
</head>
<body>
<header class="top"><a class="brand" href="index.html">${site.clientName}</a><nav><a href="index.html">Accueil</a><a href="services.html">Services</a><a class="cta" href="contact.html">Contact</a></nav></header>
<main>${body}</main>
<footer>© ${new Date().getFullYear()} ${site.clientName} · Site réalisé par AUSCII</footer>
</body>
</html>`;
}

function siteFiles(site: DemoSite): Record<string, string> {
  const t = site.theme;
  const cards = site.features
    .map(([h, p]) => `<article><span class="dot"></span><h2>${h}</h2><p>${p}</p></article>`)
    .join("");
  return {
    "index.html": page(
      site,
      "Accueil",
      `<section class="hero"><div class="wrap"><p class="kicker">${site.domain}</p><h1>${site.clientName}</h1><p class="lead">${site.tagline}</p><p>${site.intro}</p><a class="btn" href="contact.html">Nous contacter</a></div></section>
<section class="wrap cards">${cards}</section>
<section class="wrap quote"><p>${site.quote}</p></section>`,
    ),
    "services.html": page(
      site,
      "Services",
      `<section class="wrap page"><h1>Nos services</h1><div class="cards">${cards}</div></section>`,
    ),
    "contact.html": page(
      site,
      "Contact",
      `<section class="wrap page"><h1>Contact</h1><p>Écrivez-nous, nous vous répondons rapidement.</p>
<form action="${FORMS_ENDPOINT}" method="post" class="form">
<input type="text" name="_gotcha" tabindex="-1" autocomplete="off" aria-hidden="true" style="display:none">
<label>Nom <input name="nom" required></label>
<label>Email <input type="email" name="email" required></label>
<label>Message <textarea name="message" rows="5" required></textarea></label>
<input type="hidden" name="_redirect" value="/merci.html">
<button class="btn" type="submit">Envoyer</button>
</form></section>`,
    ),
    "merci.html": page(
      site,
      "Merci",
      `<section class="wrap page"><h1>Merci !</h1><p>Votre message a bien été envoyé. Nous revenons vers vous très vite.</p></section>`,
    ),
    "404.html": page(
      site,
      "Page introuvable",
      `<section class="wrap page"><h1>Page introuvable</h1><p><a href="index.html">Retour à l'accueil</a></p></section>`,
    ),
    "style.css": `:root{--c:${t.color};--bg:${t.bg};--ink:${t.ink};--accent:${t.accent};--accent-ink:${t.accentInk}}
*{box-sizing:border-box}body{margin:0;font-family:${t.font};background:var(--bg);color:var(--ink);line-height:1.6}
h1,h2,.brand{font-family:${t.headingFont}}a{color:inherit}
.top{display:flex;justify-content:space-between;align-items:center;padding:18px 48px;background:var(--bg);border-bottom:1px solid color-mix(in srgb,var(--ink) 12%,transparent)}
.brand{font-weight:700;color:var(--c);text-decoration:none;font-size:1.35rem}
nav a{margin-left:28px;text-decoration:none;opacity:.85}nav a.cta{opacity:1;background:var(--c);color:#fff;padding:8px 16px;border-radius:999px}
.wrap{max-width:1080px;margin:0 auto;padding:0 48px}
.hero{background:${t.hero};color:${t.heroInk};padding:96px 0 104px}
.hero h1{font-size:3.6rem;line-height:1.05;margin:6px 0 14px;max-width:12ch}
.kicker{text-transform:uppercase;letter-spacing:.2em;font-size:.75rem;opacity:.75;margin:0}
.lead{font-size:1.35rem;margin:0 0 8px;max-width:34ch}.hero p{max-width:52ch}
.btn{display:inline-block;margin-top:18px;background:var(--accent);color:var(--accent-ink);padding:14px 26px;border-radius:999px;text-decoration:none;border:0;font-size:1rem;font-weight:600;cursor:pointer}
.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin-top:-48px}
.page .cards{margin-top:24px}
.cards article{background:color-mix(in srgb,var(--bg) 92%,var(--c));border:1px solid color-mix(in srgb,var(--ink) 10%,transparent);border-radius:18px;padding:28px;box-shadow:0 12px 30px -18px rgba(0,0,0,.35)}
.cards h2{font-size:1.2rem;margin:10px 0 6px;color:var(--c)}.cards p{margin:0;opacity:.85}
.dot{display:block;width:36px;height:36px;border-radius:10px;background:var(--c);opacity:.9}
.quote{padding:64px 48px;text-align:center;font-size:1.4rem;font-style:italic;font-family:${t.headingFont}}
.page{padding-top:56px;padding-bottom:56px}.page h1{font-size:2.4rem;color:var(--c)}
.form{max-width:560px}.form label{display:block;margin:14px 0;font-weight:500}
.form input,.form textarea{display:block;width:100%;padding:12px;border:1px solid color-mix(in srgb,var(--ink) 25%,transparent);border-radius:10px;font:inherit;background:transparent;color:inherit}
.form .btn{background:var(--c);color:#fff}
footer{text-align:center;padding:28px;opacity:.6;font-size:.9rem}`,
  };
}

const START = new Date("2026-06-01T09:00:00Z");

function ago(days: number, hours = 0): Date {
  return new Date(Date.now() - days * 86_400_000 - hours * 3_600_000);
}

let seeding: Promise<void> | null = null;

/** Seeds the demo data once. Concurrent callers share the same run. */
export function seedDemo(): Promise<void> {
  if (!seeding) {
    seeding = seedDemoOnce().finally(() => {
      seeding = null;
    });
  }
  return seeding;
}

/**
 * Runs `fn` while holding a Postgres advisory lock, so that a reset and a seed
 * started from different requests (or module instances) never interleave.
 */
async function withDemoLock(fn: () => Promise<void>): Promise<void> {
  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(727274)`;
      await fn();
    },
    { timeout: 120_000, maxWait: 120_000 },
  );
}

async function seedDemoOnce(): Promise<void> {
  await withDemoLock(seedDemoLocked);
}

async function seedDemoLocked(): Promise<void> {
  const [serverCount, siteCount] = await Promise.all([
    prisma.server.count({ where: { isDemo: true } }),
    prisma.site.count({ where: { isDemo: true } }),
  ]);
  if (serverCount > 0 || siteCount > 0) return;

  const mock = getMockProviders();
  const settings = DEFAULT_SETTINGS;

  const servers = await Promise.all(
    [
      {
        name: "demo-01",
        ip: "51.15.42.17",
        createdAt: START,
        sites: 2,
        disk: 31,
        ram: 41,
        load: 0.18,
      },
      {
        name: "demo-02",
        ip: "51.15.87.203",
        createdAt: ago(20),
        sites: 2,
        disk: 22,
        ram: 34,
        load: 0.09,
      },
    ].map((s) =>
      prisma.server.create({
        data: {
          name: s.name,
          provider: "mock",
          providerId: `mock-srv-${s.name}`,
          ip: s.ip,
          status: "ready",
          offer: "DEV1-S",
          zone: "fr-par-1",
          vcpus: 2,
          monthlyPrice: 8.03,
          isDemo: true,
          createdAt: s.createdAt,
          metrics: {
            load15: s.load,
            vcpus: 2,
            ramUsedPct: s.ram,
            diskUsedPct: s.disk,
            diskFreeBytes: Math.round((20 * (100 - s.disk)) / 100) * 1024 ** 3,
            sitesCount: s.sites,
            collectedAt: new Date().toISOString(),
          } satisfies ServerMetrics,
        },
      }),
    ),
  );

  await prisma.expense.createMany({
    data: [
      { label: "Claude (relecture automatique)", amount: 18, period: "monthly", isDemo: true },
      {
        label: "Resend (envoi des formulaires)",
        amount: 0,
        period: "monthly",
        note: "Offre gratuite",
        isDemo: true,
      },
      {
        label: "Assurance responsabilité civile (part)",
        amount: 120,
        period: "yearly",
        isDemo: true,
      },
    ],
  });

  for (const demo of DEMO_SITES) {
    const server = servers[demo.server];
    const site = await prisma.site.create({
      data: {
        slug: demo.slug,
        clientName: demo.clientName,
        domain: demo.domain,
        previewHost: previewHostFor(demo.slug, settings),
        previewToken: randomToken(),
        formsEmail: demo.formsEmail,
        status: demo.status,
        serverId: server.id,
        gitRepo: `auscii/${demo.slug}`,
        isDemo: true,
        createdAt: ago(demo.daysAgo + 2),
        lastPublishedAt: demo.status === "live" ? ago(demo.daysAgo) : null,
        monthlyFee: demo.status === "live" ? demo.monthlyFee : null,
        domainRecord: {
          create: {
            fqdn: demo.domain,
            owned: false,
            orderStatus: "registered",
            price: demo.domain.endsWith(".com") ? 14.9 : 12.5,
            currency: "EUR",
            expiresAt: ago(demo.daysAgo - 365),
            dnsConfigured: true,
          },
        },
      },
    });

    // Two releases for live sites (so rollback has something to go back to), one for the preview site.
    const versions = demo.status === "live" ? [1, 2] : [1];
    const releases = [];
    for (const version of versions) {
      const release = await prisma.release.create({
        data: {
          siteId: site.id,
          version,
          archiveHash: randomToken(32),
          sizeBytes: 0,
          fileCount: 0,
          commitSha: randomToken(20)
            .replace(/[^a-f0-9]/g, "a")
            .slice(0, 40),
          gitTag: demo.status === "live" ? `prod-2026${String(version).padStart(4, "0")}` : null,
          createdAt: ago(demo.daysAgo + (2 - version)),
        },
      });
      const dir = releaseDir(release.id);
      await mkdir(dir, { recursive: true });
      const files = siteFiles(demo);
      if (version === 1)
        files["index.html"] = files["index.html"].replace(
          demo.tagline,
          `${demo.tagline} (première version)`,
        );
      const list = [];
      for (const [name, content] of Object.entries(files)) {
        await writeFile(path.join(dir, name), content, "utf8");
        list.push({ path: name, size: Buffer.byteLength(content) });
      }
      const analysis = await analyzeSite(dir, list);
      await prisma.release.update({
        where: { id: release.id },
        data: {
          sizeBytes: list.reduce((n, f) => n + f.size, 0),
          fileCount: list.length,
          analysis: analysis as object,
          aiReport: await mock.ai.analyzeSite({
            clientName: demo.clientName,
            files: list,
            pages: analysis.pages.map((p) => ({ path: p.path, title: p.title, text: p.text })),
          }),
        },
      });
      releases.push(release);
    }
    const latest = releases[releases.length - 1];
    await prisma.site.update({
      where: { id: site.id },
      data: {
        stagingReleaseId: latest.id,
        liveReleaseId: demo.status === "live" ? latest.id : null,
      },
    });

    await mkdir(screenshotsDir(), { recursive: true });
    const ext = await mock.screenshot.capture(
      "",
      path.join(screenshotsDir(), `${site.id}.svg`),
      demo.clientName,
    );
    await prisma.site.update({
      where: { id: site.id },
      data: { screenshotPath: `${site.id}.${ext}` },
    });

    // Deployment history with logs.
    const history: {
      kind: "provision" | "deploy" | "promote";
      env: "staging" | "production" | null;
      release: (typeof releases)[number] | null;
      at: Date;
      steps: [string, string][];
    }[] = [
      {
        kind: "provision",
        env: null,
        release: null,
        at: ago(demo.daysAgo + 2),
        steps: [
          ["server", "Serveur"],
          ["domain", "Nom de domaine"],
          ["dns", "Réglages du domaine"],
          ["repo", "Sauvegarde GitHub"],
          ["vhost", "Préparation du serveur"],
        ],
      },
    ];
    for (const r of releases) {
      history.push({
        kind: "deploy",
        env: "staging",
        release: r,
        at: ago(demo.daysAgo + (2 - r.version), 3),
        steps: [
          ["push", "Sauvegarde de la version"],
          ["deploy", "Publication de l'aperçu privé"],
          ["tls", "Connexion sécurisée"],
          ["screenshot", "Capture d'écran"],
        ],
      });
      if (demo.status === "live")
        history.push({
          kind: "promote",
          env: "production",
          release: r,
          at: ago(demo.daysAgo + (2 - r.version), 1),
          steps: [
            ["merge", "Validation de la version"],
            ["deploy", "Mise en ligne sur le domaine"],
            ["tls", "Connexion sécurisée"],
            ["screenshot", "Capture d'écran"],
          ],
        });
    }
    for (const h of history) {
      const d = await prisma.deployment.create({
        data: {
          siteId: site.id,
          kind: h.kind,
          environment: h.env,
          releaseId: h.release?.id,
          status: "succeeded",
          createdAt: h.at,
          startedAt: h.at,
          finishedAt: new Date(h.at.getTime() + 95_000),
          steps: h.steps.map(([key, label], i) => ({
            key,
            label,
            status: "done",
            startedAt: new Date(h.at.getTime() + i * 20_000).toISOString(),
            finishedAt: new Date(h.at.getTime() + (i + 1) * 20_000).toISOString(),
          })),
        },
      });
      const logs = [
        [
          "info",
          h.steps[0][0],
          `Démarrage : ${h.kind === "provision" ? "provisioning" : h.env === "staging" ? "préproduction" : "production"}`,
        ],
        ...h.steps.map(([key, label]) => ["success", key, `${label} : terminé`] as const),
        [
          "success",
          h.steps[h.steps.length - 1][0],
          h.kind === "promote" ? `${demo.domain} est en ligne.` : "Terminé",
        ],
      ] as const;
      let t = h.at.getTime();
      for (const [level, step, message] of logs) {
        t += 12_000;
        await prisma.deploymentLog.create({
          data: { deploymentId: d.id, level, step, message, ts: new Date(t) },
        });
      }
    }

    if (demo.status === "live") {
      const expires = ago(-(60 + demo.daysAgo));
      await prisma.sslCheck.create({
        data: {
          siteId: site.id,
          host: demo.domain,
          ok: true,
          issuer: "Let's Encrypt (R11)",
          expiresAt: expires,
          checkedAt: ago(0, 5),
        },
      });
      const messages = [
        {
          nom: "Claire Bernard",
          email: "claire.b@example.com",
          message: "Bonjour, êtes-vous ouverts le dimanche matin ? Merci.",
        },
        {
          nom: "Karim Haddad",
          email: "k.haddad@example.com",
          message: "Je souhaite un devis pour une prestation le mois prochain.",
        },
      ];
      for (const [i, m] of messages.entries()) {
        await prisma.formSubmission.create({
          data: {
            siteId: site.id,
            payload: m,
            fromIp: `82.64.10.${i + 1}`,
            emailedAt: ago(i + 1),
            createdAt: ago(i + 1),
          },
        });
      }
      if (demo.slug === "demo-studio-lumen") {
        // One message whose email was never sent, to show the "non transmis" state.
        await prisma.formSubmission.create({
          data: {
            siteId: site.id,
            payload: {
              nom: "Léa Fontaine",
              email: "lea.f@example.com",
              message: "Faites-vous des photos de produits ?",
            },
            fromIp: "82.64.10.9",
            env: "preview",
            createdAt: ago(0, 3),
          },
        });
      }
    }
  }
}

/** Removes everything flagged isDemo (sites cascade to releases, deployments, logs) and their files. */
export async function resetDemo(): Promise<void> {
  await withDemoLock(async () => {
    const sites = await prisma.site.findMany({
      where: { isDemo: true },
      include: { releases: true },
    });
    const { rm } = await import("node:fs/promises");
    for (const site of sites) {
      for (const r of site.releases) await rm(releaseDir(r.id), { recursive: true, force: true });
      if (site.screenshotPath)
        await rm(path.join(screenshotsDir(), site.screenshotPath), { force: true });
    }
    await prisma.site.deleteMany({ where: { isDemo: true } });
    await prisma.server.deleteMany({ where: { isDemo: true } });
    await prisma.alert.deleteMany({ where: { isDemo: true } });
    await prisma.expense.deleteMany({ where: { isDemo: true } });
    await seedDemoLocked();
  });
}
