import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Capability URLs for the in-app preview of a release.
 *
 * The preview is served with a CSP sandbox (opaque origin), so the browser does
 * not attach the SameSite session cookie to the site's own sub-requests
 * (style.css, images…). The URL therefore carries a short-lived signature that
 * grants read access to that one release.
 */
const TTL_MS = 12 * 3_600_000;
const SEP = "~";

function signature(releaseId: string, exp: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(`preview:${releaseId}:${exp}`)
    .digest("base64url")
    .slice(0, 32);
}

/** `/api/preview/<id>~<exp>~<sig>/`, valid for 12 hours. */
export function signPreviewPath(releaseId: string, secret: string, now = Date.now()): string {
  const exp = Math.floor((now + TTL_MS) / 1000).toString(36);
  return `/api/preview/${releaseId}${SEP}${exp}${SEP}${signature(releaseId, exp, secret)}/`;
}

export type PreviewToken =
  | { kind: "plain"; releaseId: string }
  | { kind: "signed"; releaseId: string }
  | { kind: "invalid" };

/** Parses the release segment of a preview URL and checks its signature, if any. */
export function readPreviewToken(segment: string, secret: string, now = Date.now()): PreviewToken {
  const parts = segment.split(SEP);
  if (parts.length === 1)
    return /^[a-z0-9]+$/i.test(segment)
      ? { kind: "plain", releaseId: segment }
      : { kind: "invalid" };
  if (parts.length !== 3) return { kind: "invalid" };
  const [releaseId, exp, sig] = parts;
  if (!/^[a-z0-9]+$/i.test(releaseId) || !/^[a-z0-9]+$/.test(exp)) return { kind: "invalid" };
  if (parseInt(exp, 36) * 1000 < now) return { kind: "invalid" };
  const expected = Buffer.from(signature(releaseId, exp, secret));
  const given = Buffer.from(sig);
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return { kind: "invalid" };
  return { kind: "signed", releaseId };
}
