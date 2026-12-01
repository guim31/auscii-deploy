# auscii-deploy

Outil web interne de l'agence AUSCII pour mettre en ligne, en quelques clics, les sites vitrine créés avec Claude Code : choix du domaine, dépôt d'un `.zip`, préproduction, publication.

> État du projet : **v1 développée (phases 0 à 8), pas encore en production**. Une passe de corrections avant mise en service a suivi l'audit de septembre 2026 ; reste l'installation du pilote avec les vrais comptes, en suivant la checklist de validation du runbook. Parcours complet en mode démo, déploiement réel SSH + Caddy, OVH (domaines et DNS), Scaleway (serveurs), GitHub (un dépôt privé par site), Resend (formulaires et alertes), Claude (rapport de relecture) et pile Docker du pilote avec son runbook d'exploitation. Installation : `infra/pilot/install.sh`, procédures et checklists dans `docs/runbook.md`.

## Démarrer

```bash
cp .env.example .env
docker compose up -d db
pnpm install && pnpm db:migrate && pnpm db:seed
pnpm dev
```

Connexion sur http://localhost:3000 avec `ADMIN_EMAIL` / `ADMIN_PASSWORD`. Voir `docs/runbook.md`.

## Documents

| Document                                     | Contenu                                                                   |
| -------------------------------------------- | ------------------------------------------------------------------------- |
| [docs/concept.md](docs/concept.md)           | Vision et parcours utilisateur                                            |
| [docs/scope-v1.md](docs/scope-v1.md)         | Périmètre fonctionnel détaillé de la v1, hors périmètre, décisions        |
| [docs/architecture.md](docs/architecture.md) | Stack technique, architecture, modèle de données, pipeline de déploiement |
| [docs/runbook.md](docs/runbook.md)           | Exploitation : installation du pilote, prérequis, incidents               |
| [docs/roadmap.md](docs/roadmap.md)           | Phases de réalisation et critères de fin                                  |
| [CLAUDE.md](CLAUDE.md)                       | Conventions pour le développement avec Claude Code                        |

## En une phrase par étape

1. **Domaine** : le gérant saisit le domaine, l'outil vérifie la disponibilité et le prix chez OVH et choisit le serveur.
2. **Provisioning** : commande du serveur si besoin, achat du domaine (après confirmation), DNS, repo GitHub, vhost.
3. **Site** : dépôt du `.zip`, vérification automatique, prévisualisation, rapport Claude.
4. **Mise en ligne** : préproduction sur `client.preview.auscii-preview.fr`, puis publication sur le domaine.
