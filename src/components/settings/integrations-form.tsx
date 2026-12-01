"use client";

import { useState, useTransition } from "react";
import { CheckCircle2Icon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  disconnectIntegrationAction,
  saveIntegrationAction,
  testIntegrationAction,
} from "@/server/actions/settings";
import type { IntegrationName } from "@/server/providers";
import { formatDateTime } from "@/lib/format";
import { ResendDomainPanel } from "./resend-domain-panel";

export type IntegrationState = {
  name: IntegrationName;
  configured: boolean;
  /** Saved fields: the value for public ones, `true` for secrets. */
  saved: Record<string, string | true>;
  updatedAt: string | null;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
};

const FIELDS: Record<
  IntegrationName,
  {
    title: string;
    description: string;
    fields: {
      key: string;
      label: string;
      hint?: string;
      secret?: boolean;
      multiline?: boolean;
      placeholder?: string;
    }[];
  }
> = {
  gandi: {
    title: "Gandi",
    description:
      "Noms de domaine. Sert à vérifier qu'un nom est libre, à l'acheter et à faire ses réglages automatiquement.",
    fields: [
      {
        key: "apiKey",
        label: "Personal Access Token",
        hint: "Jeton d'accès personnel, à créer dans le compte Gandi de l'agence (admin.gandi.net). Cochez les droits « Voir et renouveler les domaines », « Acheter des domaines » et « Gérer les enregistrements LiveDNS ».",
        secret: true,
      },
      {
        key: "organizationId",
        label: "Identifiant d'organisation (sharing_id)",
        hint: "Facultatif. Utile seulement si le compte Gandi gère plusieurs organisations : le bouton « Tester la connexion » affiche celles qui sont disponibles.",
        placeholder: "facultatif",
      },
    ],
  },
  scaleway: {
    title: "Scaleway",
    description: "Serveurs. Sert à commander et à supprimer les serveurs qui hébergent les sites.",
    fields: [
      {
        key: "secretKey",
        label: "Clé secrète (Secret key)",
        hint: "Clé API à créer dans la console Scaleway, rubrique IAM, avec la permission InstancesFullAccess sur le projet.",
        secret: true,
      },
      {
        key: "projectId",
        label: "Identifiant du projet (Project ID)",
        hint: "Visible dans la console Scaleway, sur la page des réglages du projet.",
      },
    ],
  },
  github: {
    title: "GitHub",
    description:
      "Sauvegardes. Chaque site a sa sauvegarde privée sur GitHub, avec toutes ses versions. Les gérants n'ont pas besoin de compte GitHub.",
    fields: [
      {
        key: "org",
        label: "Organisation",
        hint: "Nom de l'organisation GitHub de l'agence, tel qu'il apparaît dans l'adresse github.com/…",
        placeholder: "auscii",
      },
      {
        key: "appId",
        label: "Identifiant de l'application (App ID)",
        hint: "Sur la page de réglages de la GitHub App de l'agence. Permissions nécessaires : Contents et Administration en lecture et écriture, Metadata en lecture.",
      },
      {
        key: "installationId",
        label: "Identifiant d'installation (Installation ID)",
        hint: "Le nombre qui termine l'adresse de la page d'installation de l'application sur l'organisation.",
      },
      {
        key: "privateKey",
        label: "Clé privée (PEM)",
        hint: "Fichier .pem créé sur la page de la GitHub App (Private keys). Collez tout son contenu.",
        secret: true,
        multiline: true,
      },
    ],
  },
  resend: {
    title: "Resend",
    description:
      "Emails. Sert à transmettre les messages des formulaires de contact et à envoyer les alertes à l'agence.",
    fields: [
      {
        key: "apiKey",
        label: "Clé API (API key)",
        hint: "À créer sur resend.com, rubrique API Keys, avec l'accès complet (Full access) : l'outil gère lui-même le domaine d'envoi.",
        secret: true,
      },
      {
        key: "from",
        label: "Expéditeur (facultatif)",
        hint: "Nom et adresse affichés comme expéditeur. Laissez vide pour utiliser l'expéditeur par défaut indiqué plus bas.",
        placeholder: "AUSCII <no-reply@auscii.site>",
      },
    ],
  },
  anthropic: {
    title: "Anthropic",
    description:
      "Relecture automatique. Sert à relire les sites à l'étape 3 : référencement, accessibilité et textes.",
    fields: [
      {
        key: "apiKey",
        label: "Clé API (API key)",
        hint: "À créer sur console.anthropic.com, rubrique API Keys.",
        secret: true,
      },
      {
        key: "model",
        label: "Modèle (facultatif)",
        hint: "Laissez vide pour utiliser le modèle par défaut.",
        placeholder: "claude-opus-5 par défaut",
      },
    ],
  },
  ssh: {
    title: "Clé d'accès aux serveurs",
    description:
      "Clé avec laquelle l'outil se connecte aux serveurs. La partie publique est installée sur chaque serveur commandé.",
    fields: [
      { key: "publicKey", label: "Clé publique", multiline: true },
      { key: "privateKey", label: "Clé privée", secret: true, multiline: true },
    ],
  },
};

type MailContext = { techDomain: string; defaultSender: string };

function IntegrationCard({ state, mail }: { state: IntegrationState; mail: MailContext }) {
  const def = FIELDS[state.name];
  const initial = () =>
    Object.fromEntries(
      Object.entries(state.saved).filter(([, v]) => typeof v === "string") as [string, string][],
    );
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [pending, startTransition] = useTransition();

  function save() {
    // Secrets left empty keep their saved value; a public field emptied on purpose is removed.
    const clear = Object.keys(state.saved).filter(
      (k) => typeof state.saved[k] === "string" && !(values[k] ?? "").trim(),
    );
    startTransition(async () => {
      const res = await saveIntegrationAction(state.name, { set: values, clear });
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(`${def.title} : réglages enregistrés`);
        setValues((v) =>
          Object.fromEntries(
            Object.entries(v).filter(([k]) => !def.fields.find((f) => f.key === k)?.secret),
          ),
        );
      }
    });
  }
  function disconnect() {
    if (!confirm(`Déconnecter ${def.title} ? Toutes ses clés enregistrées seront effacées.`))
      return;
    startTransition(async () => {
      const res = await disconnectIntegrationAction(state.name);
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(`${def.title} déconnecté`);
        setValues({});
      }
    });
  }
  function test() {
    startTransition(async () => {
      const res = await testIntegrationAction(state.name);
      if (!res.ok) toast.error(res.error);
      else toast.success(res.message);
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          {def.title}
          {state.configured ? (
            <Badge variant="success">
              <CheckCircle2Icon /> Configurée
            </Badge>
          ) : (
            <Badge variant="outline">Non configurée</Badge>
          )}
        </CardTitle>
        <CardDescription>
          {def.description}
          {state.updatedAt && <> · mise à jour {formatDateTime(state.updatedAt)}</>}
          {state.lastTestAt && (
            <>
              {" "}
              · dernier test {formatDateTime(state.lastTestAt)} :{" "}
              {state.lastTestOk ? "réussi" : "échoué"}
            </>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {def.fields.map((f) => (
          <div key={f.key} className="flex flex-col gap-1.5">
            <Label htmlFor={`${state.name}-${f.key}`}>{f.label}</Label>
            {f.multiline ? (
              <Textarea
                id={`${state.name}-${f.key}`}
                value={values[f.key] ?? ""}
                onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                placeholder={
                  state.saved[f.key] === true
                    ? "•••••• enregistrée, laisser vide pour la garder"
                    : f.placeholder
                }
                className="font-mono text-xs"
                rows={3}
              />
            ) : (
              <Input
                id={`${state.name}-${f.key}`}
                type={f.secret ? "password" : "text"}
                autoComplete="off"
                value={values[f.key] ?? ""}
                onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                placeholder={
                  state.saved[f.key] === true
                    ? "•••••• enregistrée, laisser vide pour la garder"
                    : f.placeholder
                }
              />
            )}
            {f.hint && <p className="text-muted-foreground text-xs">{f.hint}</p>}
          </div>
        ))}
        <div className="flex justify-end gap-2">
          {state.configured && (
            <Button
              variant="ghost"
              className="text-destructive mr-auto"
              onClick={disconnect}
              disabled={pending}
            >
              Déconnecter
            </Button>
          )}
          <Button variant="outline" onClick={test} disabled={pending || !state.configured}>
            Tester la connexion
          </Button>
          <Button onClick={save} disabled={pending}>
            {pending && <Loader2Icon className="animate-spin" />} Enregistrer
          </Button>
        </div>
        {state.name === "resend" && (
          <ResendDomainPanel
            configured={state.configured}
            techDomain={mail.techDomain}
            defaultSender={mail.defaultSender}
          />
        )}
      </CardContent>
    </Card>
  );
}

export function IntegrationsForm({
  state,
  mail,
}: {
  state: IntegrationState[];
  mail: MailContext;
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {state.map((s) => (
        <IntegrationCard key={s.name} state={s} mail={mail} />
      ))}
    </div>
  );
}
