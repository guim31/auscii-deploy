"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import {
  GlobeIcon,
  LogOutIcon,
  ServerIcon,
  SettingsIcon,
  FlaskConicalIcon,
  WalletIcon,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Brand } from "@/components/app/brand";
import { toggleDemoAction } from "@/server/actions/settings";
import type { CurrentUser } from "@/server/session";

const NAV = [
  { href: "/", label: "Sites", icon: GlobeIcon },
  { href: "/servers", label: "Serveurs", icon: ServerIcon },
  { href: "/finances", label: "Finances", icon: WalletIcon },
  { href: "/settings", label: "Paramètres", icon: SettingsIcon },
];

function isActive(href: string, pathname: string): boolean {
  if (href === "/")
    return pathname === "/" || pathname.startsWith("/sites") || pathname.startsWith("/deploy");
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({
  user,
  demoMode,
  demoForced,
  children,
}: {
  user: CurrentUser;
  demoMode: boolean;
  demoForced: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function onToggleDemo(on: boolean) {
    startTransition(async () => {
      const res = await toggleDemoAction(on);
      if (res.error) toast.error(res.error);
      else toast.success(on ? "Mode démo activé" : "Mode démo désactivé");
      router.refresh();
    });
  }

  async function logout() {
    await authClient.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="flex min-h-full flex-1 flex-col">
      {demoMode && (
        <div className="bg-brand-soft text-brand-strong border-brand/30 border-b text-xs font-medium">
          <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-1.5">
            <FlaskConicalIcon className="size-3.5" />
            Mode démo : les sites et serveurs affichés sont fictifs, rien n'est acheté ni publié.
          </div>
        </div>
      )}
      <header className="bg-card/95 sticky top-0 z-40 border-b backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 lg:gap-8">
          <Link href="/" aria-label="Accueil" className="shrink-0">
            <Brand />
          </Link>
          <nav className="flex h-full items-stretch gap-1" aria-label="Navigation principale">
            {NAV.map((item) => {
              const active = isActive(item.href, pathname);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  aria-label={item.label}
                  title={item.label}
                  className={cn(
                    "flex items-center gap-2 border-b-2 px-2.5 text-sm font-medium whitespace-nowrap transition-colors",
                    active
                      ? "border-brand text-foreground"
                      : "text-muted-foreground hover:text-foreground border-transparent",
                  )}
                >
                  <item.icon className={cn("size-4", active && "text-brand-strong")} />
                  <span className="hidden md:inline">{item.label}</span>
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-3">
            {user.role === "admin" && (
              <label
                className="text-muted-foreground flex cursor-pointer items-center gap-2 text-sm"
                title={
                  demoForced
                    ? "Le mode démo est imposé par la configuration du serveur"
                    : "Afficher des sites fictifs pour essayer l'outil sans rien acheter"
                }
              >
                <Switch
                  checked={demoMode}
                  disabled={demoForced || pending}
                  onCheckedChange={onToggleDemo}
                  aria-label="Mode démo"
                />
                Démo
              </label>
            )}
            <span className="text-muted-foreground hidden text-sm xl:inline">{user.name}</span>
            <Button variant="ghost" size="icon" onClick={logout} title="Se déconnecter">
              <LogOutIcon />
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10">{children}</main>
    </div>
  );
}
