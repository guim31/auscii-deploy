import type { Metadata } from "next";
import { Brand } from "@/components/app/brand";
import { redirect } from "next/navigation";
import { LoginForm } from "./login-form";
import { getCurrentUser } from "@/server/session";
import { safeNext } from "@/lib/safe-next";

export const metadata: Metadata = { title: "Connexion" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  const destination = safeNext(next);
  if (await getCurrentUser()) redirect(destination);
  return (
    <main className="bg-background flex flex-1 items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="mb-10 flex flex-col items-center text-center">
          <Brand size="lg" />
          <p className="text-muted-foreground mt-4 text-sm">
            L'outil de l'agence pour mettre en ligne les sites de vos clients.
          </p>
        </div>
        <LoginForm next={destination} />
      </div>
    </main>
  );
}
