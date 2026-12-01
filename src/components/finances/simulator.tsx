"use client";

import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatEuro } from "@/lib/format";
import { cn } from "@/lib/utils";
import { parseEuro } from "./fee-input";

/**
 * "What if" calculator: fixed costs (servers, subscriptions) plus a domain name
 * per site, against N sites at a given monthly price.
 */
export function Simulator({
  fixedCosts,
  domainPerSite,
  defaultPrice,
  defaultSites,
}: {
  fixedCosts: number;
  domainPerSite: number;
  defaultPrice: number;
  defaultSites: number;
}) {
  const [price, setPrice] = useState(String(defaultPrice).replace(".", ","));
  const [sites, setSites] = useState(String(defaultSites));
  const p = parseEuro(price);
  const n = Math.max(0, Math.floor(Number(sites) || 0));
  const valid = typeof p === "number" && p > 0;
  const revenue = valid ? n * p : 0;
  const costs = fixedCosts + n * domainPerSite;
  const balance = revenue - costs;
  const margin = valid ? p - domainPerSite : 0;
  const breakEven = valid && margin > 0 ? Math.ceil(fixedCosts / margin) : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Faire un calcul rapide</CardTitle>
        <CardDescription>
          Changez le prix de l&apos;abonnement ou le nombre de sites pour voir le résultat.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sim-price">Abonnement par site (€/mois)</Label>
            <Input
              id="sim-price"
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sim-sites">Nombre de sites</Label>
            <Input
              id="sim-sites"
              type="number"
              min={0}
              value={sites}
              onChange={(e) => setSites(e.target.value)}
            />
          </div>
        </div>
        {valid ? (
          <div className="flex flex-col gap-1 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Recettes</span>
              <span>{formatEuro(revenue)} / mois</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Coûts</span>
              <span>{formatEuro(costs)} / mois</span>
            </div>
            <div
              className={cn(
                "mt-1 flex justify-between border-t pt-2 font-semibold",
                balance >= 0 ? "text-success" : "text-destructive",
              )}
            >
              <span>{balance >= 0 ? "Bénéfice" : "Perte"}</span>
              <span>{formatEuro(Math.abs(balance))} / mois</span>
            </div>
            <p className="text-muted-foreground mt-2">
              {breakEven === null
                ? "À ce prix, un site coûte plus qu'il ne rapporte."
                : breakEven === 0
                  ? "À ce prix, l'activité est rentable dès le premier site."
                  : `À ce prix, il faut ${breakEven} site${breakEven > 1 ? "s" : ""} pour couvrir les coûts.`}
            </p>
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">Saisissez un prix, par exemple 29.</p>
        )}
        <p className="text-muted-foreground text-xs">
          Calcul basé sur les serveurs et abonnements actuels ({formatEuro(fixedCosts)} par mois) et
          environ {formatEuro(domainPerSite)} par mois de nom de domaine par site. Au-delà de la
          place disponible, chaque nouveau serveur ajoute son prix mensuel.
        </p>
      </CardContent>
    </Card>
  );
}
