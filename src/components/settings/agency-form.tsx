"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon, RotateCcwIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { resetDemoAction, saveAgencyAction } from "@/server/actions/settings";
import type { Settings } from "@/server/settings";

function Field({
  id,
  label,
  hint,
  ...props
}: React.ComponentProps<typeof Input> & { id: string; label: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} name={id} {...props} />
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  );
}

export function AgencyForm({ settings, demoForced }: { settings: Settings; demoForced: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [values, setValues] = useState<Record<string, string>>({
    agencyName: settings.agencyName,
    alertEmail: settings.alertEmail,
    techDomain: settings.techDomain,
    protectedDomains: (settings.protectedDomains ?? []).join(", "),
    previewDomain: settings.previewDomain ?? "",
    previewSubdomain: settings.previewSubdomain,
    confirmPreviewChange: "",
    defaultOffer: settings.defaultOffer,
    defaultZone: settings.defaultZone,
    contactEmail: settings.domainContact.email,
    diskUsedPctMax: String(settings.capacity.diskUsedPctMax),
    ramUsedPctMax: String(settings.capacity.ramUsedPctMax),
    loadPerVcpuMax: String(settings.capacity.loadPerVcpuMax),
    sitesHardCap: String(settings.capacity.sitesHardCap),
    warnPct: String(settings.capacity.warnPct),
  });
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setValues((prev) => ({ ...prev, [k]: value }));
  };

  function save() {
    startTransition(async () => {
      const res = await saveAgencyAction(values);
      if (!res.ok) toast.error(res.error);
      else {
        toast.success("Paramètres enregistrés");
        setValues((v) => ({ ...v, confirmPreviewChange: "" }));
      }
      router.refresh();
    });
  }
  function reset() {
    if (!confirm("Réinitialiser les données de démonstration ?")) return;
    startTransition(async () => {
      const res = await resetDemoAction();
      if (!res.ok) toast.error(res.error);
      else toast.success("Démo réinitialisée");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Identité et domaine technique</CardTitle>
          <CardDescription>
            Le domaine technique (chez OVH) porte l'outil (deploy.…) et l'adresse d'envoi des
            emails. Les aperçus privés des clients doivent vivre sur un autre domaine, acheté pour
            cet usage : le code des sites clients ne partage alors jamais les cookies de l'outil. Le
            domaine principal de l'agence n'est jamais modifié.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field
            id="agencyName"
            label="Nom de l'agence"
            value={values.agencyName}
            onChange={set("agencyName")}
          />
          <Field
            id="alertEmail"
            label="Email des alertes"
            type="email"
            value={values.alertEmail}
            onChange={set("alertEmail")}
            placeholder="contact@auscii.com"
            hint="Reçoit les alertes : nom de domaine qui expire, connexion sécurisée en panne, mise en ligne en échec."
          />
          <Field
            id="techDomain"
            label="Domaine technique"
            value={values.techDomain}
            onChange={set("techDomain")}
          />
          <Field
            id="previewDomain"
            label="Domaine des aperçus privés"
            value={values.previewDomain}
            onChange={set("previewDomain")}
            placeholder="auscii-preview.fr"
            hint={
              values.previewDomain
                ? `Aperçus privés : client.${values.previewSubdomain}.${values.previewDomain}`
                : `Vide : client.${values.previewSubdomain}.${values.techDomain} (déconseillé, même domaine que l'outil)`
            }
          />
          <Field
            id="protectedDomains"
            label="Domaines protégés"
            value={values.protectedDomains}
            onChange={set("protectedDomains")}
            placeholder="auscii.com"
            hint="Jamais achetés ni modifiés par l'outil (DNS, emails), refusés pour un site. auscii.com porte les emails de l'agence."
          />
          <Field
            id="previewSubdomain"
            label="Sous-domaine des aperçus privés"
            value={values.previewSubdomain}
            onChange={set("previewSubdomain")}
          />
          <label className="flex items-start gap-2 text-xs sm:col-span-2">
            <input
              type="checkbox"
              className="mt-0.5 size-4"
              checked={values.confirmPreviewChange === "yes"}
              onChange={(e) => {
                const value = e.target.checked ? "yes" : "";
                setValues((prev) => ({ ...prev, confirmPreviewChange: value }));
              }}
            />
            <span className="text-muted-foreground">
              Je sais que changer le domaine technique ou celui des aperçus privés casse les liens
              d'aperçu déjà envoyés : il faudra republier ces aperçus.
            </span>
          </label>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Serveurs et registrar</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field
            id="defaultOffer"
            label="Offre Scaleway par défaut"
            value={values.defaultOffer}
            onChange={set("defaultOffer")}
            hint="Identifiant Scaleway exact, ex. DEV1-S (2 vCPU, 2 Go). Jamais remplacé par une autre offre."
          />
          <Field
            id="defaultZone"
            label="Zone"
            value={values.defaultZone}
            onChange={set("defaultZone")}
          />
          <Field
            id="contactEmail"
            label="Email de contact technique"
            type="email"
            value={values.contactEmail}
            onChange={set("contactEmail")}
            hint="Contact des certificats HTTPS des serveurs (Let's Encrypt)."
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Titulaire des domaines</CardTitle>
          <CardDescription>
            Les domaines sont achetés chez OVH, au nom de l'agence : le titulaire est le compte OVH
            de l'agence. Sa raison sociale, son adresse et son SIREN (exigé pour un domaine en .fr)
            se règlent dans l'espace client OVH, rubrique « Mon compte ». Les achats sont payés avec
            le moyen de paiement par défaut de ce compte.
          </CardDescription>
        </CardHeader>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Capacité des serveurs</CardTitle>
          <CardDescription>
            Un serveur n'accueille plus de nouveau site au-delà de ces seuils ; un nouveau serveur
            est alors proposé. Le seuil d'alerte signale les serveurs qui approchent de la limite.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <Field
            id="diskUsedPctMax"
            label="Disque max (%)"
            type="number"
            value={values.diskUsedPctMax}
            onChange={set("diskUsedPctMax")}
          />
          <Field
            id="ramUsedPctMax"
            label="Mémoire max (%)"
            type="number"
            value={values.ramUsedPctMax}
            onChange={set("ramUsedPctMax")}
          />
          <Field
            id="loadPerVcpuMax"
            label="Charge max par vCPU"
            type="number"
            step="0.1"
            value={values.loadPerVcpuMax}
            onChange={set("loadPerVcpuMax")}
          />
          <Field
            id="sitesHardCap"
            label="Plafond de sites par serveur"
            type="number"
            value={values.sitesHardCap}
            onChange={set("sitesHardCap")}
          />
          <Field
            id="warnPct"
            label="Seuil d'alerte (% du max)"
            type="number"
            value={values.warnPct}
            onChange={set("warnPct")}
          />
        </CardContent>
      </Card>
      <div className="flex items-center justify-between">
        {settings.demoMode ? (
          <Button variant="outline" onClick={reset} disabled={pending}>
            <RotateCcwIcon /> Réinitialiser la démo
          </Button>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-3">
          {demoForced && (
            <span className="text-muted-foreground text-xs">
              Mode démo forcé par DEMO_MODE=true
            </span>
          )}
          <Button onClick={save} disabled={pending}>
            {pending && <Loader2Icon className="animate-spin" />} Enregistrer
          </Button>
        </div>
      </div>
    </div>
  );
}
