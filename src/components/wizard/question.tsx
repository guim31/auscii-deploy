"use client";

import { CheckCircle2Icon } from "lucide-react";
import { cn } from "@/lib/utils";

/** A closed question answered by picking one of a few large options. */
export function Choice<T extends string>({
  name,
  value,
  onChange,
  options,
}: {
  name: string;
  value: T | null;
  onChange: (v: T) => void;
  options: { value: T; label: string; hint: string; disabled?: boolean }[];
}) {
  return (
    <div role="radiogroup" aria-label={name} className="grid gap-2 sm:grid-cols-2">
      {options.map((o) => {
        const selected = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            className={cn(
              "flex items-start gap-3 rounded-lg border p-4 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50",
              selected
                ? "border-brand bg-brand-soft/40 ring-brand/30 ring-2"
                : "hover:border-foreground/30 bg-card",
            )}
          >
            <span
              className={cn(
                "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                selected && "border-brand-strong",
              )}
            >
              {selected && <span className="bg-brand-strong size-2 rounded-full" />}
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="font-medium">{o.label}</span>
              <span className="text-muted-foreground text-xs">{o.hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** One numbered question of the step; later questions appear once earlier ones are answered. */
export function Question({
  n,
  title,
  done,
  children,
}: {
  n: number;
  title: string;
  done: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-card rounded-xl border p-5 shadow-xs sm:p-6">
      <h2 className="mb-4 flex items-center gap-3 text-base font-semibold">
        <span
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-full border text-sm",
            done ? "bg-primary text-primary-foreground border-primary" : "text-muted-foreground",
          )}
        >
          {done ? <CheckCircle2Icon className="size-4" /> : n}
        </span>
        {title}
      </h2>
      <div className="flex flex-col gap-4">{children}</div>
    </section>
  );
}
