"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2Icon,
  Loader2Icon,
  SearchIcon,
  XCircleIcon,
  AlertTriangleIcon,
  ArrowRightIcon,
} from "lucide-react";
import { toast } from "sonner";
import { checkDomainAction, submitStep1Action } from "@/server/actions/sites";
import type { DomainAvailability } from "@/server/providers/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatEuro, formatMoney } from "@/lib/format";
import { isValidFqdn, normalizeFqdn } from "@/lib/slug";
import { cn } from "@/lib/utils";
import { Choice, Question } from "@/components/wizard/question";

export type PlacementView =
  | { kind: "existing"; serverName: string; sitesCount: number; status: string }
  | {
      kind: "new-server";
      offerId: string;
      offerPrice: number | null;
      offerError: string | null;
      reasons: string[];
    };

type DomainChoice = "buy" | "owned";
type EmailChoice = "existing" | "domain" | "none";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function DomainStep({
  siteId,
  initial,
  placement,
  isAdmin,
  registrarConfigured,
}: {
  registrarConfigured: boolean;
  siteId: string;
  initial: {
    clientName: string;
    fqdn: string;
    owned: boolean;
    formsEmail: string;
    mailAlias: string | null;
    price: number | null;
    currency: string | null;
  };
  placement: PlacementView;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [domainChoice, setDomainChoice] = useState<DomainChoice | null>(
    !registrarConfigured ? "owned" : initial.fqdn ? (initial.owned ? "owned" : "buy") : null,
  );
  const [fqdn, setFqdn] = useState(initial.fqdn);
  const [emailChoice, setEmailChoice] = useState<EmailChoice | null>(
    initial.mailAlias ? "domain" : initial.formsEmail ? "existing" : initial.fqdn ? "none" : null,
  );
  // The client's usual address: receives the form messages, and the forwarded email.
  const [usualEmail, setUsualEmail] = useState(initial.formsEmail);
  const [localPart, setLocalPart] = useState(initial.mailAlias ?? "contact");
  const [check, setCheck] = useState<DomainAvailability | null>(
    initial.fqdn && initial.price
      ? {
          fqdn: initial.fqdn,
          available: true,
          price: initial.price,
          currency: initial.currency ?? "EUR",
        }
      : null,
  );
  const [suggestions, setSuggestions] = useState<DomainAvailability[]>([]);
  const [checking, startCheck] = useTransition();
  const [submitting, startSubmit] = useTransition();
  const [confirmPurchase, setConfirmPurchase] = useState(false);
  const [confirmServer, setConfirmServer] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const owned = domainChoice === "owned";
  const normalized = normalizeFqdn(fqdn);
  const checked = check?.fqdn === normalized ? check : null;

  const domainReady =
    domainChoice === "owned"
      ? isValidFqdn(normalized)
      : domainChoice === "buy"
        ? Boolean(checked?.available && confirmPurchase)
        : false;

  const formsEmail = emailChoice === "none" ? "" : usualEmail.trim();
  const mailAlias = emailChoice === "domain" ? localPart.trim().toLowerCase() : null;
  const emailReady =
    emailChoice === "none" ||
    (emailChoice !== null &&
      EMAIL_PATTERN.test(formsEmail) &&
      (mailAlias === null || /^[a-z0-9]([a-z0-9._-]*[a-z0-9])?$/.test(mailAlias)));

  const serverReady =
    placement.kind === "existing" || (placement.offerPrice !== null && confirmServer);
  const canSubmit = domainReady && emailReady && serverReady;

  function runCheck(value = fqdn) {
    setError(null);
    setConfirmPurchase(false);
    startCheck(async () => {
      const res = await checkDomainAction(value);
      if (!res.ok) {
        setError(res.error);
        setCheck(null);
        return;
      }
      setFqdn(res.result.fqdn);
      setCheck(res.result);
      setSuggestions(res.suggestions);
    });
  }

  function submit() {
    setError(null);
    startSubmit(async () => {
      const res = await submitStep1Action(siteId, {
        clientName: initial.clientName,
        fqdn: normalized,
        owned,
        formsEmail,
        mailAlias,
        price: owned ? null : (checked?.price ?? null),
        currency: owned ? null : (checked?.currency ?? null),
        confirmPurchase: !owned && confirmPurchase,
        confirmServerOrder: confirmServer,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.success("Préparation lancée");
      router.push(`/deploy/${siteId}/step-2`);
    });
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <Question n={1} title="Le client a-t-il déjà un nom de domaine ?" done={domainReady}>
        <Choice<DomainChoice>
          name="Le client a-t-il déjà un nom de domaine ?"
          value={domainChoice}
          onChange={(v) => {
            setDomainChoice(v);
            setError(null);
          }}
          options={[
            {
              value: "buy",
              label: "Non, il faut en acheter un",
              hint: registrarConfigured
                ? "Acheté chez OVH depuis l'outil, renouvelé chaque année."
                : "Indisponible : OVH n'est pas encore connecté (Paramètres, Services connectés).",
              disabled: !registrarConfigured,
            },
            {
              value: "owned",
              label: "Oui, il en a déjà un",
              hint: "Rien n'est acheté. Vous indiquez simplement lequel.",
            },
          ]}
        />

        {domainChoice === "buy" && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="fqdn">Quel nom souhaitez-vous ?</Label>
            <div className="flex gap-2">
              <Input
                id="fqdn"
                placeholder="boulangerie-dupont.fr"
                value={fqdn}
                onChange={(e) => setFqdn(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    runCheck();
                  }
                }}
              />
              <Button
                type="button"
                variant="secondary"
                onClick={() => runCheck()}
                disabled={checking || normalized.length < 4}
              >
                {checking ? <Loader2Icon className="animate-spin" /> : <SearchIcon />} Vérifier
              </Button>
            </div>
            <p className="text-muted-foreground text-xs">
              Tapez le nom puis « Vérifier » : l'outil regarde s'il est libre et combien il coûte.
            </p>
            {checked && (
              <div
                className={cn(
                  "flex items-center gap-2 text-sm",
                  checked.available ? "text-success" : "text-destructive",
                )}
                data-testid="domain-check"
              >
                {checked.available ? (
                  <CheckCircle2Icon className="size-4" />
                ) : (
                  <XCircleIcon className="size-4" />
                )}
                {checked.available ? (
                  <>{checked.fqdn} est disponible</>
                ) : (
                  <>
                    {checked.fqdn} n'est pas disponible
                    {checked.reason ? ` (${checked.reason.toLowerCase()})` : ""}
                  </>
                )}
              </div>
            )}
            {suggestions.some((s) => s.available && s.fqdn !== checked?.fqdn) && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted-foreground">Autres possibilités :</span>
                {suggestions
                  .filter((s) => s.available && s.fqdn !== checked?.fqdn)
                  .map((s) => (
                    <button
                      key={s.fqdn}
                      type="button"
                      onClick={() => {
                        setFqdn(s.fqdn);
                        setCheck(s);
                        setConfirmPurchase(false);
                      }}
                      className="hover:bg-accent rounded-full border px-2.5 py-1"
                    >
                      {s.fqdn} · {formatMoney(s.price, s.currency)}
                    </button>
                  ))}
              </div>
            )}
            {checked?.available && (
              <label className="bg-muted/50 mt-2 flex items-start gap-3 rounded-lg border p-4 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4"
                  checked={confirmPurchase}
                  onChange={(e) => setConfirmPurchase(e.target.checked)}
                  disabled={!isAdmin}
                  data-testid="confirm-purchase"
                />
                <span>
                  J'achète <strong>{checked.fqdn}</strong> pour{" "}
                  <strong>{formatMoney(checked.price, checked.currency)}</strong> la première année,
                  puis renouvellement chaque année.
                  {!isAdmin && (
                    <span className="text-muted-foreground block text-xs">
                      Seul un administrateur de l'agence peut confirmer un achat.
                    </span>
                  )}
                </span>
              </label>
            )}
          </div>
        )}

        {domainChoice === "owned" && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="fqdn">Quel est son nom de domaine ?</Label>
            <Input
              id="fqdn"
              placeholder="boulangerie-dupont.fr"
              value={fqdn}
              onChange={(e) => setFqdn(e.target.value)}
            />
            <p className="text-muted-foreground text-xs">
              S'il n'est pas dans le compte OVH de l'agence, la page du site indiquera les réglages
              à faire chez son fournisseur.
            </p>
          </div>
        )}
      </Question>

      {domainReady && (
        <Question
          n={2}
          title="Où le client recevra-t-il les messages de son formulaire de contact ?"
          done={emailReady}
        >
          <div className="grid gap-2">
            <Choice<EmailChoice>
              name="Adresse de réception des messages"
              value={emailChoice}
              onChange={setEmailChoice}
              options={[
                {
                  value: "existing",
                  label: "Sur une adresse qu'il utilise déjà",
                  hint: "Par exemple son adresse Gmail ou Orange.",
                },
                {
                  value: "domain",
                  label: `Sur une adresse en @${normalized}`,
                  hint: "Plus professionnel : l'outil crée contact@… et la renvoie vers son adresse habituelle.",
                },
              ]}
            />
            <Choice<EmailChoice>
              name="Pas d'adresse pour l'instant"
              value={emailChoice}
              onChange={setEmailChoice}
              options={[
                {
                  value: "none",
                  label: "Pas d'adresse pour l'instant",
                  hint: "Les messages restent consultables dans l'outil, sur la page du site.",
                },
              ]}
            />
          </div>

          {emailChoice === "domain" && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="localPart">Adresse à créer</Label>
              <div className="flex items-center">
                <Input
                  id="localPart"
                  value={localPart}
                  onChange={(e) => setLocalPart(e.target.value.replace(/[\s@]/g, ""))}
                  className="rounded-r-none"
                />
                <span className="bg-muted text-muted-foreground flex h-9 items-center rounded-r-md border border-l-0 px-3 text-sm whitespace-nowrap">
                  @{normalized}
                </span>
              </div>
            </div>
          )}

          {(emailChoice === "existing" || emailChoice === "domain") && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="formsEmail">
                {emailChoice === "domain"
                  ? "Vers quelle adresse renvoyer les emails reçus ?"
                  : "Son adresse email"}
              </Label>
              <Input
                id="formsEmail"
                type="email"
                placeholder="jean.dupont@gmail.com"
                value={usualEmail}
                onChange={(e) => setUsualEmail(e.target.value)}
              />
              {emailChoice === "domain" && (
                <p className="text-muted-foreground text-xs">
                  L'adresse qu'il consulte déjà. L'outil crée {localPart || "contact"}@{normalized}{" "}
                  chez OVH pendant la préparation : tout ce qui y arrive (formulaire du site, emails
                  de ses clients) est renvoyé ici. Aucune boîte mail à gérer.
                </p>
              )}
            </div>
          )}
        </Question>
      )}

      {domainReady && emailReady && (
        <Question n={3} title="Hébergement" done={serverReady}>
          {placement.kind === "existing" ? (
            <p className="text-sm">
              Rien à faire : le site sera installé sur <strong>{placement.serverName}</strong>, un
              serveur de l'agence qui a encore de la place ({placement.sitesCount} site
              {placement.sitesCount > 1 ? "s" : ""} déjà dessus).
            </p>
          ) : (
            <>
              <p className="text-sm">
                Tous les serveurs de l'agence sont pleins. Il faut en louer un nouveau
                {placement.offerPrice !== null && (
                  <>
                    , pour environ <strong>{formatEuro(placement.offerPrice)} par mois</strong>
                  </>
                )}
                . Il servira aussi aux prochains sites.
              </p>
              {placement.offerPrice === null ? (
                <Alert variant="destructive">
                  <AlertTriangleIcon />
                  <AlertDescription>
                    Impossible de louer un serveur pour l'instant (
                    {placement.offerError ?? "prix de l'offre indisponible"}). Vérifiez Scaleway
                    dans Paramètres, Services connectés, ou déclarez un serveur loué à la main sur
                    la page Serveurs.
                  </AlertDescription>
                </Alert>
              ) : (
                <label className="bg-muted/50 flex items-start gap-3 rounded-lg border p-4 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4"
                    checked={confirmServer}
                    onChange={(e) => setConfirmServer(e.target.checked)}
                    disabled={!isAdmin}
                  />
                  <span>
                    Je confirme la commande de ce serveur
                    {!isAdmin && (
                      <span className="text-muted-foreground block text-xs">
                        Seul un administrateur de l'agence peut confirmer une commande.
                      </span>
                    )}
                  </span>
                </label>
              )}
            </>
          )}
        </Question>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertTriangleIcon />
          <AlertTitle>Impossible de continuer</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {canSubmit && (
        <div className="flex flex-col items-end gap-2">
          <Button size="lg" onClick={submit} disabled={submitting} data-testid="start-provisioning">
            {submitting && <Loader2Icon className="animate-spin" />}
            Préparer l'hébergement <ArrowRightIcon />
          </Button>
          <p className="text-muted-foreground text-xs">
            {owned ? "Aucun achat de domaine." : `Achat de ${normalized}.`}
            {mailAlias ? ` Création de ${mailAlias}@${normalized}.` : ""}
            {placement.kind === "new-server" ? " Location d'un nouveau serveur." : ""} La
            préparation prend quelques minutes.
          </p>
        </div>
      )}
    </div>
  );
}
