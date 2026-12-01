import { env } from "./env";
import { signPreviewPath } from "./preview-url";

/** Signed in-app preview URL of a release (see preview-url.ts). */
export function previewPath(releaseId: string): string {
  return signPreviewPath(releaseId, env().APP_ENCRYPTION_KEY);
}
