"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRightIcon,
  CheckCircle2Icon,
  WrenchIcon,
  RefreshCwIcon,
  FileArchiveIcon,
  InfoIcon,
  Loader2Icon,
  SparklesIcon,
  TriangleAlertIcon,
  UploadCloudIcon,
  XCircleIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { fixFormsAction, getAiReportAction, retryAiReportAction } from "@/server/actions/sites";
import { aiReportRetryable } from "@/lib/ai-report";
import type { Analysis } from "@/server/releases/analyze";
import type { AiReport, Finding } from "@/server/providers/types";
import { formatBytes } from "@/server/capacity";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export type ReleaseView = {
  id: string;
  version: number;
  previewPath: string;
  createdAt: string;
  sizeBytes: number;
  fileCount: number;
  analysis: Analysis | null;
  aiReport: AiReport | null;
};

function IssueIcon({ level }: { level: "error" | "warn" | "info" | "ok" }) {
  if (level === "error") return <XCircleIcon className="text-destructive size-4 shrink-0" />;
  if (level === "warn") return <TriangleAlertIcon className="size-4 shrink-0 text-amber-600" />;
  if (level === "ok") return <CheckCircle2Icon className="text-success size-4 shrink-0" />;
  return <InfoIcon className="text-primary size-4 shrink-0" />;
}

function FindingList({ title, items }: { title: string; items: Finding[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <div className="text-muted-foreground mb-1 text-xs font-medium tracking-wide uppercase">
        {title}
      </div>
      <ul className="flex flex-col gap-1 text-sm">
        {items.map((f, i) => (
          <li key={i} className="flex items-start gap-2">
            <IssueIcon level={f.level} />
            <span>{f.message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function UploadStep({
  siteId,
  releases,
  hasInfra,
}: {
  siteId: string;
  releases: ReleaseView[];
  hasInfra: boolean;
}) {
  const [current, setCurrent] = useState<ReleaseView | null>(releases[0] ?? null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [retrying, setRetrying] = useState(false);
  // Bumped after an in-place fix so the preview iframe reloads.
  const [previewKey, setPreviewKey] = useState(0);
  // AI reports fetched after the initial render, keyed by release id.
  const [fetchedReports, setFetchedReports] = useState<Record<string, AiReport>>({});
  const inputRef = useRef<HTMLInputElement>(null);
  const aiReport = current ? (current.aiReport ?? fetchedReports[current.id] ?? null) : null;

  useEffect(() => {
    if (!current || current.aiReport || fetchedReports[current.id]) return;
    const releaseId = current.id;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const report = await getAiReportAction(releaseId);
      if (stop) return;
      if (report) setFetchedReports((prev) => ({ ...prev, [releaseId]: report }));
      else timer = setTimeout(poll, 2500);
    };
    timer = setTimeout(poll, 1500);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [current, fetchedReports]);

  const upload = useCallback(
    (file: File) => {
      if (!/\.zip$/i.test(file.name)) {
        toast.error("Choisissez le dossier du site au format .zip.");
        return;
      }
      setUploading(true);
      setProgress(0);
      const form = new FormData();
      form.append("file", file);
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `/api/sites/${siteId}/upload`);
      xhr.upload.onprogress = (e) =>
        e.lengthComputable && setProgress(Math.round((e.loaded / e.total) * 100));
      xhr.onload = () => {
        setUploading(false);
        let body: {
          error?: string;
          releaseId?: string;
          version?: number;
          previewPath?: string;
          analysis?: Analysis;
        } = {};
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          /* ignore */
        }
        if (xhr.status >= 400 || !body.releaseId || !body.previewPath) {
          toast.error(body.error ?? "L'envoi n'a pas abouti. Réessayez.");
          return;
        }
        toast.success(`Version ${body.version} reçue`);
        setCurrent({
          id: body.releaseId,
          version: body.version!,
          previewPath: body.previewPath,
          createdAt: new Date().toISOString(),
          sizeBytes: body.analysis?.sizeBytes ?? 0,
          fileCount: body.analysis?.fileCount ?? 0,
          analysis: body.analysis ?? null,
          aiReport: null,
        });
      };
      xhr.onerror = () => {
        setUploading(false);
        toast.error("L'envoi n'a pas abouti. Vérifiez votre connexion puis réessayez.");
      };
      xhr.send(form);
    },
    [siteId],
  );

  const analysis = current?.analysis ?? null;
  const unwiredForms = analysis?.forms.filter((f) => !f.wired).length ?? 0;

  async function retryReport() {
    if (!current) return;
    setRetrying(true);
    const res = await retryAiReportAction(current.id);
    setRetrying(false);
    if (!res.ok) return void toast.error(res.error);
    toast.success("Nouvelle relecture demandée");
    setFetchedReports((prev) => {
      const next = { ...prev };
      delete next[current.id];
      return next;
    });
    setCurrent({ ...current, aiReport: null });
  }

  async function fixFormsNow() {
    if (!current) return;
    setFixing(true);
    const res = await fixFormsAction(current.id);
    setFixing(false);
    if (!res.ok) return void toast.error(res.error);
    toast.success(`${res.fixed} formulaire(s) corrigé(s)`);
    setCurrent({ ...current, analysis: res.analysis });
    setPreviewKey((k) => k + 1);
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Déposer le site</CardTitle>
          <CardDescription>
            Le dossier du site préparé avec Claude Code, compressé au format .zip (50 Mo maximum).
            Il est vérifié puis affiché ici, avant toute mise en ligne.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div
            role="button"
            tabIndex={0}
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => e.key === "Enter" && inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const file = e.dataTransfer.files[0];
              if (file) upload(file);
            }}
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-10 text-center transition-colors",
              dragging ? "border-primary bg-accent" : "hover:bg-muted/50",
            )}
            data-testid="dropzone"
          >
            <input
              ref={inputRef}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              data-testid="zip-input"
              onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
            />
            {uploading ? (
              <Loader2Icon className="text-primary size-8 animate-spin" />
            ) : (
              <UploadCloudIcon className="text-muted-foreground size-8" />
            )}
            <div className="font-medium">
              {uploading
                ? `Envoi… ${progress} %`
                : "Glissez le dossier du site (.zip) ici, ou cliquez pour le choisir"}
            </div>
            <div className="text-muted-foreground text-xs">
              La page d'accueil (index.html) doit être à la racine du .zip, ou dans un seul dossier
            </div>
          </div>
        </CardContent>
      </Card>

      {current && analysis && (
        <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
          <div className="flex flex-col gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <FileArchiveIcon className="size-4" /> Version {current.version}
                  <Badge variant={analysis.ok ? "success" : "destructive"}>
                    {analysis.ok ? "Site complet" : "Site incomplet"}
                  </Badge>
                </CardTitle>
                <CardDescription>
                  {analysis.pages.length} page(s) · {analysis.fileCount} fichiers ·{" "}
                  {formatBytes(analysis.sizeBytes)} · reçue le {formatDateTime(current.createdAt)}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col gap-1.5 text-sm" data-testid="analysis-issues">
                  {analysis.issues.length === 0 && (
                    <li className="flex items-center gap-2">
                      <IssueIcon level="ok" /> Aucun problème détecté.
                    </li>
                  )}
                  {analysis.issues.map((issue, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <IssueIcon level={issue.level} />
                      <span>{issue.message}</span>
                    </li>
                  ))}
                </ul>
                {!analysis.ok && (
                  <p className="text-destructive mt-3 text-sm">
                    Corrigez les points en rouge dans le dossier du site, puis déposez-le à nouveau
                    pour continuer.
                  </p>
                )}
                {unwiredForms > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-3"
                    onClick={fixFormsNow}
                    disabled={fixing}
                    data-testid="fix-forms"
                  >
                    {fixing ? <Loader2Icon className="animate-spin" /> : <WrenchIcon />} Réparer les
                    formulaires de contact ({unwiredForms})
                  </Button>
                )}
                {analysis.brokenLinks.length > 0 && (
                  <details className="text-muted-foreground mt-3 text-xs">
                    <summary className="cursor-pointer">Voir les liens cassés</summary>
                    <ul className="mt-1 list-disc pl-5">
                      {analysis.brokenLinks.slice(0, 20).map((b, i) => (
                        <li key={i}>
                          {b.page} → {b.href}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <SparklesIcon className="size-4" /> Relecture automatique
                </CardTitle>
                <CardDescription>
                  {!aiReport
                    ? "Relecture en cours. Vous pouvez continuer sans attendre."
                    : aiReportRetryable(aiReport.generatedBy)
                      ? "La relecture n'a pas pu être faite."
                      : "Conseils sur le référencement, l'accessibilité et les textes du site."}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {aiReport ? (
                  <>
                    <p className="text-sm">{aiReport.summary}</p>
                    <FindingList title="Référencement (Google)" items={aiReport.seo} />
                    <FindingList title="Accessibilité" items={aiReport.accessibility} />
                    <FindingList title="Textes" items={aiReport.content} />
                    {aiReportRetryable(aiReport.generatedBy) && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="self-start"
                        onClick={retryReport}
                        disabled={retrying}
                        data-testid="retry-ai-report"
                      >
                        {retrying ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}{" "}
                        Relancer la relecture
                      </Button>
                    )}
                    <details className="text-muted-foreground text-sm">
                      <summary className="cursor-pointer">Détails techniques</summary>
                      <p className="mt-1 text-xs">Produit par : {aiReport.generatedBy}</p>
                    </details>
                  </>
                ) : (
                  <div className="text-muted-foreground flex items-center gap-2 text-sm">
                    <Loader2Icon className="size-4 animate-spin" /> Lecture des pages…
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card className="gap-0 overflow-hidden py-0">
            <div className="flex items-center justify-between border-b px-4 py-2 text-sm">
              <span className="font-medium">Aperçu</span>
              <a
                href={current.previewPath}
                target="_blank"
                rel="noreferrer"
                className="text-primary text-xs hover:underline"
              >
                Ouvrir dans un onglet
              </a>
            </div>
            <iframe
              key={previewKey}
              src={current.previewPath}
              title="Aperçu du site"
              className="h-[560px] w-full bg-white"
              sandbox="allow-scripts allow-forms"
              data-testid="preview-frame"
            />
          </Card>
        </div>
      )}

      <div className="flex items-center justify-between">
        {releases.length > 1 && current && (
          <div className="text-muted-foreground text-xs">
            Versions précédentes :{" "}
            {releases
              .filter((r) => r.id !== current.id)
              .map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className="mr-2 underline"
                  onClick={() => setCurrent(r)}
                >
                  version {r.version}
                </button>
              ))}
          </div>
        )}
        <Button
          size="lg"
          asChild
          disabled={!current || !analysis?.ok}
          className={cn("ml-auto", (!current || !analysis?.ok) && "pointer-events-none opacity-50")}
          data-testid="go-step-4"
        >
          <Link
            href={current && analysis?.ok ? `/deploy/${siteId}/step-4?release=${current.id}` : "#"}
          >
            {hasInfra ? "Continuer vers la mise en ligne" : "Continuer"} <ArrowRightIcon />
          </Link>
        </Button>
      </div>
    </div>
  );
}
