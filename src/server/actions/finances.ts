"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "../db";
import { getCurrentUser } from "../session";
import { getSettings } from "../settings";
import { audit } from "../audit";

type Result = { ok: true } | { ok: false; error: string };

const amount = z.number().finite().min(0, "Le montant ne peut pas être négatif.").max(100_000);

function refresh(siteId?: string) {
  revalidatePath("/finances");
  if (siteId) revalidatePath(`/sites/${siteId}`);
}

/** Sets (or clears, with null) the monthly fee a client pays for its site. */
export async function setSiteFeeAction(siteId: string, fee: number | null): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Votre session a expiré. Reconnectez-vous." };
  const parsed = amount.nullable().safeParse(fee);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const site = await prisma.site.findUnique({ where: { id: siteId } });
  if (!site) return { ok: false, error: "Site introuvable." };
  await prisma.site.update({ where: { id: siteId }, data: { monthlyFee: parsed.data } });
  await audit(user, "site.fee", {
    target: site.clientName,
    amount: parsed.data ?? undefined,
    currency: "EUR",
  });
  refresh(siteId);
  return { ok: true };
}

const expenseSchema = z.object({
  label: z.string().trim().min(1, "Donnez un nom à la dépense.").max(80),
  amount,
  period: z.enum(["monthly", "yearly"]),
  note: z.string().trim().max(200).optional(),
});

export type ExpenseInput = z.input<typeof expenseSchema>;

export async function saveExpenseAction(id: string | null, input: ExpenseInput): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Votre session a expiré. Reconnectez-vous." };
  const parsed = expenseSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const data = { ...parsed.data, note: parsed.data.note || null };
  if (id) {
    await prisma.expense.update({ where: { id }, data });
  } else {
    const { demoMode } = await getSettings();
    await prisma.expense.create({ data: { ...data, isDemo: demoMode } });
  }
  await audit(user, id ? "expense.update" : "expense.create", {
    target: data.label,
    amount: data.amount,
    currency: "EUR",
  });
  refresh();
  return { ok: true };
}

export async function deleteExpenseAction(id: string): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Votre session a expiré. Reconnectez-vous." };
  const expense = await prisma.expense.findUnique({ where: { id } });
  if (!expense) return { ok: true };
  await prisma.expense.delete({ where: { id } });
  await audit(user, "expense.delete", { target: expense.label });
  refresh();
  return { ok: true };
}
