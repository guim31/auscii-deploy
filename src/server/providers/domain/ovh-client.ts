/**
 * Minimal client for the OVHcloud API v1 (https://eu.api.ovh.com/1.0).
 *
 * Authentication: application key (AK), application secret (AS) and consumer
 * key (CK). Each request is signed with
 * `"$1$" + sha1hex(AS + "+" + CK + "+" + METHOD + "+" + fullUrl + "+" + body + "+" + timestamp)`,
 * the timestamp being the OVH server time (GET /auth/time, unauthenticated),
 * as in OVH's official clients (go-ovh, python-ovh).
 *
 * Secrets never appear in logs or error messages; errors are translated for
 * the deployment console.
 */

import { createHash } from "node:crypto";
import {
  cleanSecret,
  fetchWithRetry,
  hasForbiddenHeaderChars,
  invalidSecretMessage,
  NetworkError,
  networkErrorReason,
  readBody,
  sanitizeMessage,
  type FetchLike,
  type RetryOptions,
} from "../http-utils";

export const OVH_API = "https://eu.api.ovh.com/1.0";

export type { FetchLike };

export type OvhCredentials = {
  applicationKey: string;
  applicationSecret: string;
  consumerKey: string;
};

export class OvhError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "OvhError";
  }
}

/** OVH error body: `{ "class": "Client::NotFound", "message": "…" }`. */
export type OvhErrorBody = { class?: string; message?: string; errorCode?: string };

export function describeOvhError(
  status: number,
  body: OvhErrorBody | null,
  fallback: string,
): string {
  const message = body?.message ?? fallback;
  switch (status) {
    case 401:
      return `Clés OVH invalides ou expirées (${message}). Vérifiez l'application key, l'application secret et la consumer key (Paramètres > Services connectés).`;
    case 403:
      return `La clé OVH n'a pas les droits nécessaires (${message}). Recréez la consumer key avec les droits listés dans le runbook.`;
    case 404:
      return `Ressource introuvable chez OVH : ${message}.`;
    case 409:
      return `Conflit chez OVH : ${message}.`;
    case 429:
      return "Trop de requêtes vers OVH, réessayez dans une minute.";
    default:
      if (status === 400) return `OVH a refusé la demande : ${message}.`;
      return `Erreur OVH (${status}) : ${message}.`;
  }
}

/** `"$1$" + sha1(AS+CK+METHOD+URL+BODY+TS)`, the signature expected in X-Ovh-Signature. */
export function ovhSignature(
  applicationSecret: string,
  consumerKey: string,
  method: string,
  url: string,
  body: string,
  timestamp: number,
): string {
  const payload = [applicationSecret, consumerKey, method.toUpperCase(), url, body, timestamp].join(
    "+",
  );
  return `$1$${createHash("sha1").update(payload).digest("hex")}`;
}

/** Builds a query string from defined values only. */
export function query(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : "";
}

export class OvhClient {
  private readonly ak: string;
  private readonly as: string;
  private readonly ck: string;
  /** OVH time minus local time, in seconds; read once from /auth/time. */
  private timeDelta: number | null = null;

  constructor(
    creds: OvhCredentials,
    private readonly fetchImpl: FetchLike = (input, init) => fetch(input, init),
    private readonly timeoutMs = 20_000,
    private readonly retry: RetryOptions = {},
    private readonly now: () => number = () => Date.now(),
  ) {
    this.ak = cleanSecret(creds.applicationKey);
    this.as = cleanSecret(creds.applicationSecret);
    this.ck = cleanSecret(creds.consumerKey);
  }

  private get secrets() {
    return [this.as, this.ck];
  }

  private async serverTime(): Promise<number> {
    const local = Math.floor(this.now() / 1000);
    if (this.timeDelta === null) {
      let res: Response;
      try {
        res = await fetchWithRetry(
          this.fetchImpl,
          `${OVH_API}/auth/time`,
          { method: "GET", headers: { Accept: "application/json" } },
          { timeoutMs: this.timeoutMs, ...this.retry },
        );
      } catch (err) {
        const reason = err instanceof NetworkError ? err.reason : networkErrorReason(err);
        throw new OvhError(`OVH injoignable (${reason}).`, 0);
      }
      const data = await readBody(res);
      const ts = typeof data === "number" ? data : Number(data);
      if (!res.ok || !Number.isFinite(ts))
        throw new OvhError(
          `Heure du serveur OVH illisible (/auth/time, ${res.status}).`,
          res.status,
        );
      this.timeDelta = ts - local;
    }
    return local + this.timeDelta;
  }

  /** Performs a signed request and parses JSON. `expect` lists the accepted status codes. GETs are retried on 429/5xx. */
  async request<T>(
    method: string,
    path: string,
    opts: { body?: unknown; expect?: number[] } = {},
  ): Promise<{ status: number; data: T }> {
    for (const [label, value] of [
      ["L'application key OVH", this.ak],
      ["L'application secret OVH", this.as],
      ["La consumer key OVH", this.ck],
    ] as const)
      if (hasForbiddenHeaderChars(value)) throw new OvhError(invalidSecretMessage(label), 0);
    const url = OVH_API + path;
    const body = opts.body !== undefined ? JSON.stringify(opts.body) : "";
    const timestamp = await this.serverTime();
    let res: Response;
    try {
      res = await fetchWithRetry(
        this.fetchImpl,
        url,
        {
          method,
          headers: {
            Accept: "application/json",
            ...(body ? { "Content-Type": "application/json;charset=utf-8" } : {}),
            "X-Ovh-Application": this.ak,
            "X-Ovh-Consumer": this.ck,
            "X-Ovh-Timestamp": String(timestamp),
            "X-Ovh-Signature": ovhSignature(this.as, this.ck, method, url, body, timestamp),
          },
          body: body || undefined,
        },
        { timeoutMs: this.timeoutMs, secrets: this.secrets, ...this.retry },
      );
    } catch (err) {
      const reason =
        err instanceof NetworkError ? err.reason : networkErrorReason(err, this.secrets);
      throw new OvhError(`OVH injoignable (${reason}).`, 0);
    }
    const data = await readBody(res);
    const accepted = opts.expect ?? [200, 201, 202, 204];
    if (!accepted.includes(res.status)) {
      const errBody = data && typeof data === "object" ? (data as OvhErrorBody) : null;
      throw new OvhError(
        sanitizeMessage(describeOvhError(res.status, errBody, `${method} ${path}`), this.secrets),
        res.status,
        data,
      );
    }
    return { status: res.status, data: data as T };
  }
}
