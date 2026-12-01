"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2Icon, HistoryIcon, PlugIcon, UserIcon, UsersIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const ITEMS = [
  {
    href: "/settings/agency",
    label: "Agence",
    hint: "Coordonnées, domaines, mode démo",
    icon: Building2Icon,
    admin: true,
  },
  {
    href: "/settings/users",
    label: "Utilisateurs",
    hint: "Qui a accès à l'outil",
    icon: UsersIcon,
    admin: true,
  },
  {
    href: "/settings/integrations",
    label: "Services connectés",
    hint: "Gandi, Scaleway, GitHub…",
    icon: PlugIcon,
    admin: true,
  },
  {
    href: "/settings/audit",
    label: "Journal des actions",
    hint: "Qui a fait quoi, et quand",
    icon: HistoryIcon,
    admin: true,
  },
  {
    href: "/settings/account",
    label: "Mon compte",
    hint: "Mot de passe",
    icon: UserIcon,
  },
];

/** Sub-navigation of the Paramètres section. */
export function SettingsNav({ isAdmin }: { isAdmin: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Paramètres" className="flex gap-2 overflow-x-auto md:flex-col md:gap-1">
      {ITEMS.filter((i) => !i.admin || isAdmin).map((item) => {
        const active = pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex shrink-0 items-start gap-3 rounded-lg border-l-2 px-3 py-2.5 text-sm transition-colors",
              active
                ? "border-brand bg-card font-medium shadow-xs"
                : "text-muted-foreground hover:bg-card hover:text-foreground border-transparent",
            )}
          >
            <item.icon className={cn("mt-0.5 size-4", active && "text-brand-strong")} />
            <span className="flex flex-col">
              {item.label}
              <span className="text-muted-foreground hidden text-xs font-normal md:inline">
                {item.hint}
              </span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
