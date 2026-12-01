"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { formatEuro } from "@/lib/format";
import { monthlyAmount, type FinanceExpense } from "@/lib/finances";
import { deleteExpenseAction, saveExpenseAction } from "@/server/actions/finances";
import { parseEuro } from "./fee-input";

export type ExpenseRow = FinanceExpense & { note: string | null };

type Draft = { label: string; amount: string; period: "monthly" | "yearly"; note: string };
const EMPTY: Draft = { label: "", amount: "", period: "monthly", note: "" };

/** Subscriptions and other recurring costs, entered by hand. */
export function ExpensesCard({ expenses }: { expenses: ExpenseRow[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [pending, startTransition] = useTransition();

  function edit(e: ExpenseRow | null) {
    setEditing(e ? e.id : "new");
    setDraft(
      e
        ? {
            label: e.label,
            amount: String(e.amount).replace(".", ","),
            period: e.period,
            note: e.note ?? "",
          }
        : EMPTY,
    );
  }

  function save() {
    const amount = parseEuro(draft.amount);
    if (amount === null || amount === "invalid")
      return void toast.error("Saisissez un montant en euros, par exemple 18 ou 4,50.");
    startTransition(async () => {
      const res = await saveExpenseAction(editing === "new" ? null : editing, {
        label: draft.label,
        amount,
        period: draft.period,
        note: draft.note,
      });
      if (!res.ok) return void toast.error(res.error);
      toast.success("Dépense enregistrée");
      setEditing(null);
      router.refresh();
    });
  }

  function remove(e: ExpenseRow) {
    if (!confirm(`Supprimer « ${e.label} » des dépenses ?`)) return;
    startTransition(async () => {
      const res = await deleteExpenseAction(e.id);
      if (!res.ok) return void toast.error(res.error);
      router.refresh();
    });
  }

  const form = (
    <div className="bg-muted/50 flex flex-col gap-2 rounded-lg border p-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_7rem_8rem]">
        <Input
          autoFocus
          placeholder="Nom, par exemple Claude ou assurance"
          value={draft.label}
          onChange={(e) => {
            const value = e.target.value;
            setDraft((prev) => ({ ...prev, label: value }));
          }}
          aria-label="Nom de la dépense"
        />
        <Input
          inputMode="decimal"
          placeholder="Montant €"
          value={draft.amount}
          onChange={(e) => {
            const value = e.target.value;
            setDraft((prev) => ({ ...prev, amount: value }));
          }}
          aria-label="Montant en euros hors taxes"
          className="text-right"
        />
        <NativeSelect
          value={draft.period}
          onChange={(e) => {
            const value = e.target.value as Draft["period"];
            setDraft((prev) => ({ ...prev, period: value }));
          }}
          aria-label="Fréquence"
        >
          <option value="monthly">par mois</option>
          <option value="yearly">par an</option>
        </NativeSelect>
      </div>
      <Input
        placeholder="Note (facultatif)"
        value={draft.note}
        onChange={(e) => {
          const value = e.target.value;
          setDraft((prev) => ({ ...prev, note: value }));
        }}
        aria-label="Note"
      />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
          Annuler
        </Button>
        <Button size="sm" onClick={save} disabled={pending || !draft.label.trim()}>
          {pending && <Loader2Icon className="animate-spin" />} Enregistrer
        </Button>
      </div>
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Abonnements et autres dépenses</CardTitle>
        <CardDescription>
          Ce que l&apos;agence paie chaque mois pour cette activité, en plus des serveurs et des
          noms de domaine : outils, abonnements, assurance…
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {expenses.length === 0 && editing !== "new" && (
          <p className="text-muted-foreground text-sm">Aucune dépense saisie.</p>
        )}
        {expenses.map((e) =>
          editing === e.id ? (
            <div key={e.id}>{form}</div>
          ) : (
            <div
              key={e.id}
              className="group flex items-center gap-3 border-b py-2 text-sm last:border-0"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate">{e.label}</div>
                {e.note && <div className="text-muted-foreground truncate text-xs">{e.note}</div>}
              </div>
              <div className="text-right">
                <div>{formatEuro(monthlyAmount(e))} / mois</div>
                {e.period === "yearly" && (
                  <div className="text-muted-foreground text-xs">{formatEuro(e.amount)} par an</div>
                )}
              </div>
              <div className="flex gap-1 opacity-60 group-hover:opacity-100">
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7"
                  onClick={() => edit(e)}
                  title="Modifier"
                >
                  <PencilIcon className="size-3.5" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="text-destructive size-7"
                  onClick={() => remove(e)}
                  title="Supprimer"
                >
                  <Trash2Icon className="size-3.5" />
                </Button>
              </div>
            </div>
          ),
        )}
        {editing === "new" ? (
          form
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="mt-1 self-start"
            onClick={() => edit(null)}
          >
            <PlusIcon /> Ajouter une dépense
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
