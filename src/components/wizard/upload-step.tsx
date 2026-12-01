"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRightIcon,
  CheckCircle2Icon,
  WrenchIcon,
  RefreshCwIcon,
  ExternalLinkIcon,
  InfoIcon,
  Loader2Icon,
  SparklesIcon,
  TriangleAlertIcon,
  UploadCloudIcon,
  XCircleIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Choice, Question } from "@/components/wizard/question";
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
  createdAt: string;
  sizeBytes: number;
  fileCount: number;
  /** Without page texts (analysisForClient). */
  analysis: Analysis | null;
  aiReport: AiReport | null;
  /** Signed preview URL, computed on the server (previewUrl). */
  previewUrl: string;
};

/** Same limit as the server (MAX_ZIP_BYTES), checked before sending. */
const MAX_ZIP_MB = 50;
/** The report usually takes well under a minute; past this, offer to start it again. */
const AI_REPORT_WAIT_MS = 3 * 60_000;

function plural(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`;
}

const LEVEL_ORDER = { error: 0, warn: 1, info: 2, ok: 3 } as const;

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
  // Answers of the manager for the current version; reset when another version is shown.
  const [previewOk, setPreviewOk] = useState<"yes" | "no" | null>(null);
  const [formsKept, setFormsKept] = useState(false);
  const [retrying, setRetrying] = useState(false);
  // Bumped after an in-place fix so the preview iframe reloads.
  const [previewKey, setPreviewKey] = useState(0);
  // AI reports fetched after the initial render, keyed by release id.
  const [fetchedReports, setFetchedReports] = useState<Record<string, AiReport>>({});
  // Releases whose report did not arrive in time: polling stopped, "Relancer" shown.
  const [reportTimedOut, setReportTimedOut] = useState<Record<string, boolean>>({});
  const inputRef = useRef<HTMLInputElement>(null);
  const aiReport = current ? (current.aiReport ?? fetchedReports[current.id] ?? null) : null;
  const waitingReport = Boolean(current && !aiReport && !reportTimedOut[current.id]);

  useEffect(() => {
    if (!current || !waitingReport) return;
    const releaseId = current.id;
    const deadline = Date.now() + AI_REPORT_WAIT_MS;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const report = await getAiReportAction(releaseId).catch(() => null);
      if (stop) return;
      if (report) setFetchedReports((prev) => ({ ...prev, [releaseId]: report }));
      else if (Date.now() > deadline) setReportTimedOut((prev) => ({ ...prev, [releaseId]: true }));
      else timer = setTimeout(poll, 2500);
    };
    timer = setTimeout(poll, 1500);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [current, waitingReport]);

  const upload = useCallback(
    (file: File) => {
      if (uploading) return;
      if (!/\.zip$/i.test(file.name)) {
        toast.error("Déposez le dossier du site au format .zip.");
        return;
      }
      if (file.size > MAX_ZIP_MB * 1024 ** 2) {
        toast.error(`Fichier trop lourd (maximum ${MAX_ZIP_MB} Mo).`);
        return;
      }
      setUploading(true);
      setProgress(0);
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `/api/sites/${siteId}/upload`);
      xhr.setRequestHeader("Content-Type", "application/zip");
      xhr.upload.onprogress = (e) =>
        e.lengthComputable && setProgress(Math.round((e.loaded / e.total) * 100));
      xhr.onload = () => {
        setUploading(false);
        let body: {
          error?: string;
          releaseId?: string;
          version?: number;
          analysis?: Analysis;
          previewUrl?: string;
        } = {};
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          /* ignore */
        }
        if (xhr.status >= 400 || !body.releaseId) {
          toast.error(body.error ?? "Échec de l'envoi");
          return;
        }
        toast.success(`Version ${body.version} reçue`);
        setPreviewOk(null);
        setFormsKept(false);
        setCurrent({
          id: body.releaseId,
          version: body.version!,
          createdAt: new Date().toISOString(),
          sizeBytes: body.analysis?.sizeBytes ?? 0,
          fileCount: body.analysis?.fileCount ?? 0,
          analysis: body.analysis ?? null,
          aiReport: null,
          previewUrl: body.previewUrl ?? "",
        });
      };
      xhr.onerror = () => {
        setUploading(false);
        toast.error("Échec de l'envoi, vérifiez la connexion et réessayez.");
      };
      xhr.send(file);
    },
    [siteId, uploading],
  );

  const analysis = current?.analysis ?? null;
  const unwiredForms =
    analysis?.forms.filter((f) => (f.kind ?? "contact") === "contact" && !f.wired).length ?? 0;

  async function retryReport() {
    if (!current) return;
    setRetrying(true);
    const res = await retryAiReportAction(current.id);
    setRetrying(false);
    if (!res.ok) return void toast.error(res.error);
    toast.success("Nouvelle analyse demandée");
    setFetchedReports((prev) => {
      const next = { ...prev };
      delete next[current.id];
      return next;
    });
    setReportTimedOut((prev) => ({ ...prev, [current.id]: false }));
    setCurrent({ ...current, aiReport: null });
  }

  async function fixFormsNow() {
    if (!current) return;
    setFixing(true);
    const res = await fixFormsAction(current.id);
    setFixing(false);
    if (!res.ok) return void toast.error(res.error);
    toast.success(
      res.fixed > 0
        ? `${plural(res.fixed, "formulaire corrigé", "formulaires corrigés")}`
        : "Aucun formulaire à corriger",
    );
    setCurrent({ ...current, analysis: res.analysis });
    setPreviewKey((k) => k + 1);
  }

  const errors = analysis?.issues.filter((i) => i.level === "error") ?? [];
  const formsDone = unwiredForms === 0 || formsKept;
  const complete = Boolean(analysis?.ok);
  const canContinue = Boolean(current && complete && formsDone && previewOk === "yes");

  function pickFile() {
    if (!uploading) inputRef.current?.click();
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <Question
        n={1}
        title={
          current ? `Fichiers reçus : version ${current.version}` : "Déposez les fichiers du site"
        }
        done={Boolean(current)}
      >
        <div
          role="button"
          tabIndex={uploading ? -1 : 0}
          aria-disabled={uploading}
          aria-describedby="dropzone-help"
          onClick={pickFile}
          onKeyDown={(e) => {
            if (uploading || (e.key !== "Enter" && e.key !== " ")) return;
            e.preventDefault();
            pickFile();
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!uploading) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const file = e.dataTransfer.files[0];
            if (file && !uploading) upload(file);
          }}
          className={cn(
            "flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed text-center transition-colors",
            current ? "p-5" : "p-10",
            uploading
              ? "cursor-progress opacity-70"
              : dragging
                ? "border-primary bg-accent cursor-pointer"
                : "hover:bg-muted/50 cursor-pointer",
          )}
          data-testid="dropzone"
        >
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            data-testid="zip-input"
            disabled={uploading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              // Reset so that choosing the same file again triggers a new upload.
              e.target.value = "";
              if (file) upload(file);
            }}
          />
          {uploading ? (
            <Loader2Icon className="text-primary size-8 animate-spin" />
          ) : (
            <UploadCloudIcon className="text-muted-foreground size-8" />
          )}
          <div className="font-medium" aria-live="polite">
            {uploading
              ? progress < 100
                ? `Envoi… ${progress} %`
                : "Vérification du site…"
              : current
                ? "Déposer une version corrigée"
                : "Glissez le fichier .zip ici, ou cliquez pour le choisir"}
          </div>
          <div id="dropzone-help" className="text-muted-foreground text-xs">
            Le dossier du site créé avec Claude Code, compressé en .zip ({MAX_ZIP_MB} Mo maximum).
            Pour le compresser : clic droit sur le dossier, puis « Compresser ».
          </div>
        </div>
        {current && (
          <p className="text-muted-foreground text-xs">
            {plural(current.fileCount, "fichier", "fichiers")} · {formatBytes(current.sizeBytes)}
            {analysis ? ` · ${plural(analysis.pages.length, "page", "pages")}` : ""} · reçue{" "}
            {formatDateTime(current.createdAt)}
            {releases.length > 1 && (
              <>
                {" "}
                · versions précédentes :{" "}
                {releases
                  .filter((r) => r.id !== current.id)
                  .map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className="mr-1.5 underline"
                      onClick={() => {
                        setCurrent(r);
                        setPreviewOk(null);
                        setFormsKept(false);
                      }}
                    >
                      v{r.version}
                    </button>
                  ))}
              </>
            )}
          </p>
        )}
      </Question>

      {current && analysis && (
        <Question n={2} title="Le site est-il complet ?" done={complete && formsDone}>
          <div className="flex items-center gap-2">
            <Badge variant={complete ? "success" : "destructive"}>
              {complete ? "Site complet" : "Site incomplet"}
            </Badge>
            <span className="text-sm">
              {complete
                ? "Il ne manque rien pour le mettre en ligne."
                : `${plural(errors.length, "problème empêche", "problèmes empêchent")} la mise en ligne.`}
            </span>
          </div>
          <ul className="flex flex-col gap-1.5 text-sm" data-testid="analysis-issues">
            {analysis.issues.length === 0 && (
              <li className="flex items-center gap-2">
                <IssueIcon level="ok" /> Aucun point d'attention.
              </li>
            )}
            {[...analysis.issues]
              .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level])
              .map((issue, i) => (
                <li key={i} className="flex items-start gap-2">
                  <IssueIcon level={issue.level} />
                  <span>{issue.message}</span>
                </li>
              ))}
          </ul>
          {analysis.brokenLinks.length > 0 && (
            <details className="text-muted-foreground text-xs">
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
          {!complete && (
            <Alert variant="warning">
              <TriangleAlertIcon />
              <AlertDescription>
                Corrigez ces points avec Claude Code, puis déposez la nouvelle version ci-dessus.
              </AlertDescription>
            </Alert>
          )}
          {unwiredForms > 0 && !formsKept && (
            <div className="bg-muted/50 flex flex-col gap-3 rounded-lg border p-4">
              <p className="text-sm">
                <strong>
                  {unwiredForms > 1
                    ? `${unwiredForms} formulaires de contact ne sont pas reliés`
                    : "Le formulaire de contact n'est pas relié"}{" "}
                  à l'outil.
                </strong>{" "}
                Sans cela, les messages des visiteurs n'arriveront nulle part. Le relier
                automatiquement ?
              </p>
              <div className="flex flex-wrap gap-2">
                <Button onClick={fixFormsNow} disabled={fixing} data-testid="fix-forms">
                  {fixing ? <Loader2Icon className="animate-spin" /> : <WrenchIcon />} Oui, le
                  relier
                </Button>
                <Button variant="outline" onClick={() => setFormsKept(true)} disabled={fixing}>
                  Non, laisser tel quel
                </Button>
              </div>
            </div>
          )}
        </Question>
      )}

      {current && analysis && (
        <section className="bg-card rounded-xl border p-5 shadow-xs sm:p-6">
          <h2 className="mb-1 flex items-center gap-2 text-base font-semibold">
            <SparklesIcon className="size-4" /> L'avis de Claude
            <span className="text-muted-foreground text-xs font-normal">(facultatif)</span>
          </h2>
          <p className="text-muted-foreground mb-3 text-xs">
            {aiReport
              ? aiReport.generatedBy
              : waitingReport
                ? "Lecture des pages en cours, vous pouvez continuer sans attendre."
                : "Le rapport n'est pas arrivé. Vous pouvez le relancer, ou continuer sans."}
          </p>
          {aiReport ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm">{aiReport.summary}</p>
              {aiReport.seo.length + aiReport.accessibility.length + aiReport.content.length >
                0 && (
                <details className="text-sm">
                  <summary className="text-muted-foreground cursor-pointer text-xs">
                    Voir les conseils détaillés
                  </summary>
                  <div className="mt-3 flex flex-col gap-3">
                    <FindingList title="Référencement (Google)" items={aiReport.seo} />
                    <FindingList title="Accessibilité" items={aiReport.accessibility} />
                    <FindingList title="Contenu" items={aiReport.content} />
                  </div>
                </details>
              )}
              {aiReportRetryable(aiReport.generatedBy) && (
                <Button
                  variant="outline"
                  size="sm"
                  className="self-start"
                  onClick={retryReport}
                  disabled={retrying}
                  data-testid="retry-ai-report"
                >
                  {retrying ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />} Relancer
                  l'analyse
                </Button>
              )}
            </div>
          ) : waitingReport ? (
            <div className="text-muted-foreground flex items-center gap-2 text-sm" role="status">
              <Loader2Icon className="size-4 animate-spin" /> Lecture des pages…
            </div>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={retryReport}
              disabled={retrying}
              data-testid="retry-ai-report"
            >
              {retrying ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />} Relancer
              l'analyse
            </Button>
          )}
        </section>
      )}

      {current && complete && formsDone && (
        <Question n={3} title="Le site s'affiche-t-il correctement ?" done={previewOk === "yes"}>
          <div className="overflow-hidden rounded-lg border">
            <div className="bg-muted/50 flex items-center justify-between border-b px-3 py-1.5 text-xs">
              <span className="text-muted-foreground">Aperçu, visible par vous seul</span>
              {current.previewUrl && (
                <a
                  href={current.previewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary flex items-center gap-1 hover:underline"
                >
                  <ExternalLinkIcon className="size-3" /> Ouvrir en grand
                </a>
              )}
            </div>
            {current.previewUrl ? (
              <iframe
                key={previewKey}
                src={current.previewUrl}
                title="Aperçu du site"
                className="h-[520px] w-full bg-white"
                sandbox="allow-scripts allow-forms allow-popups allow-modals"
                referrerPolicy="no-referrer"
                data-testid="preview-frame"
              />
            ) : (
              <div className="text-muted-foreground flex h-[520px] items-center justify-center p-6 text-sm">
                Rechargez la page pour afficher l'aperçu.
              </div>
            )}
          </div>
          <Choice<"yes" | "no">
            name="Le site s'affiche-t-il correctement ?"
            value={previewOk}
            onChange={setPreviewOk}
            options={[
              {
                value: "yes",
                label: "Oui, c'est bon",
                hint: "Textes, images et pages sont ceux attendus.",
              },
              {
                value: "no",
                label: "Non, il faut le corriger",
                hint: "Vous déposerez une version corrigée.",
              },
            ]}
          />
          {previewOk === "no" && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span>Corrigez le site avec Claude Code, puis déposez la nouvelle version.</span>
              <Button variant="outline" size="sm" onClick={pickFile}>
                <UploadCloudIcon /> Déposer la version corrigée
              </Button>
            </div>
          )}
        </Question>
      )}

      {canContinue && (
        <div className="flex justify-end">
          <Button size="lg" asChild data-testid="go-step-4">
            <Link href={`/deploy/${siteId}/step-4?release=${current!.id}`}>
              {hasInfra ? "Continuer vers la mise en ligne" : "Continuer"} <ArrowRightIcon />
            </Link>
          </Button>
        </div>
      )}
    </div>
  );
}
