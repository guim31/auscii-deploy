"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CopyIcon, KeyRoundIcon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { generateSshKeysAction, importSshKeyAction } from "@/server/actions/settings";

export function SshKeysCard({ publicKey }: { publicKey: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [privateKey, setPrivateKey] = useState("");
  const [showImport, setShowImport] = useState(false);

  function generate() {
    if (
      publicKey &&
      !confirm(
        "Une clé existe déjà. Si vous en créez une nouvelle, l'outil ne pourra plus accéder aux serveurs déjà installés tant que la nouvelle clé publique n'y est pas ajoutée (fichier authorized_keys). Continuer ?",
      )
    )
      return;
    startTransition(async () => {
      const res = await generateSshKeysAction();
      if (!res.ok) return void toast.error(res.error);
      toast.success(`Nouvelle clé créée (empreinte ${res.fingerprint})`);
      router.refresh();
    });
  }

  function importKey() {
    startTransition(async () => {
      const res = await importSshKeyAction(privateKey);
      if (!res.ok) return void toast.error(res.error);
      toast.success(`Clé importée (empreinte ${res.fingerprint})`);
      setPrivateKey("");
      setShowImport(false);
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <KeyRoundIcon className="size-4" /> Clé d'accès aux serveurs
          {publicKey ? (
            <Badge variant="success">Clé prête</Badge>
          ) : (
            <Badge variant="outline">Aucune clé</Badge>
          )}
        </CardTitle>
        <CardDescription>
          L'outil utilise cette clé pour se connecter aux serveurs et y publier les sites (clé SSH).
          La partie privée reste chiffrée dans l'outil. La partie publique est installée sur chaque
          serveur par le script d'installation.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {publicKey && (
          <div className="flex flex-col gap-1.5">
            <Label>Clé publique</Label>
            <div className="flex items-start gap-2">
              <code className="bg-muted flex-1 rounded-md p-2 text-xs break-all">{publicKey}</code>
              <Button
                size="icon"
                variant="outline"
                onClick={() =>
                  navigator.clipboard
                    .writeText(publicKey)
                    .then(() => toast.success("Clé publique copiée"))
                }
                title="Copier la clé publique"
              >
                <CopyIcon />
              </Button>
            </div>
          </div>
        )}
        {showImport && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ssh-import">Clé privée existante (format OpenSSH)</Label>
            <Textarea
              id="ssh-import"
              rows={5}
              className="font-mono text-xs"
              value={privateKey}
              onChange={(e) => setPrivateKey(e.target.value)}
              placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
            />
          </div>
        )}
        <div className="flex justify-end gap-2">
          {showImport ? (
            <>
              <Button variant="outline" onClick={() => setShowImport(false)} disabled={pending}>
                Annuler
              </Button>
              <Button onClick={importKey} disabled={pending || !privateKey.trim()}>
                {pending && <Loader2Icon className="animate-spin" />} Importer
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => setShowImport(true)} disabled={pending}>
                Importer une clé
              </Button>
              <Button onClick={generate} disabled={pending} data-testid="generate-ssh-keys">
                {pending && <Loader2Icon className="animate-spin" />}{" "}
                {publicKey ? "Créer une nouvelle clé" : "Créer la clé"}
              </Button>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
