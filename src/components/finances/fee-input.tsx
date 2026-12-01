"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { setSiteFeeAction } from "@/server/actions/finances";

/** Parses "29", "29,90", "29.9 €" into a number; empty means "no fee". */
export function parseEuro(text: string): number | null | "invalid" {
  const t = text.replace(/\s|€/g, "").replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : "invalid";
}

function display(fee: number | null): string {
  if (fee === null) return "";
  return (Number.isInteger(fee) ? String(fee) : fee.toFixed(2)).replace(".", ",");
}

/** Inline editor of a site's monthly fee, saved when the field loses focus. */
export function FeeInput({
  siteId,
  fee,
  className,
}: {
  siteId: string;
  fee: number | null;
  className?: string;
}) {
  const router = useRouter();
  const [value, setValue] = useState(display(fee));
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  function save() {
    const parsed = parseEuro(value);
    if (parsed === "invalid") {
      toast.error("Saisissez un montant en euros, par exemple 29 ou 29,90.");
      return;
    }
    if (parsed === fee) return;
    startTransition(async () => {
      const res = await setSiteFeeAction(siteId, parsed);
      if (!res.ok) return void toast.error(res.error);
      setValue(display(parsed));
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
      router.refresh();
    });
  }

  return (
    <div className={cn("relative flex items-center", className)}>
      <Input
        value={value}
        inputMode="decimal"
        placeholder="à saisir"
        aria-label="Abonnement mensuel du client, en euros hors taxes"
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        className={cn("h-8 w-36 pr-14 text-right", fee === null && "border-amber-400")}
      />
      <span className="text-muted-foreground pointer-events-none absolute right-2.5 text-xs">
        {pending ? (
          <Loader2Icon className="size-3.5 animate-spin" />
        ) : saved ? (
          <CheckIcon className="text-success size-3.5" />
        ) : (
          "€/mois"
        )}
      </span>
    </div>
  );
}
