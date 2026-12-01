/* eslint-disable @next/next/no-img-element -- small static logos, no optimisation needed */
import { cn } from "@/lib/utils";

/** AUSCII logo with the tool's name (images from auscii.com, in public/brand). */
export function Brand({ size = "md", className }: { size?: "md" | "lg"; className?: string }) {
  if (size === "lg") {
    return (
      <span className={cn("flex flex-col items-center", className)}>
        <img
          src="/brand/auscii-logo.png"
          alt="AUSCII, la tribu de la com"
          className="h-36 w-auto"
        />
        <span className="text-brand-strong mt-4 text-xs font-semibold tracking-[0.25em] uppercase">
          Mise en ligne
        </span>
      </span>
    );
  }
  return (
    <span className={cn("flex shrink-0 items-center gap-2.5", className)}>
      <img src="/brand/auscii-gem.png" alt="" className="h-9 w-auto" />
      <span className="flex flex-col gap-1">
        <img src="/brand/auscii-wordmark.png" alt="AUSCII" className="h-[22px] w-auto" />
        <span className="text-brand-strong text-[0.6rem] leading-none font-semibold tracking-[0.2em] whitespace-nowrap uppercase">
          Mise en ligne
        </span>
      </span>
    </span>
  );
}
