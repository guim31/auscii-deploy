/**
 * Integration fields that are not secrets (identifiers, sender address, model…).
 * Their saved value is shown back in the settings form so it can be edited;
 * every other field is a secret and only its presence is ever reported.
 */
export const PUBLIC_INTEGRATION_FIELDS: Record<string, readonly string[]> = {
  gandi: ["organizationId"],
  scaleway: ["projectId"],
  github: ["org", "appId", "installationId"],
  resend: ["from"],
  anthropic: ["model"],
  ssh: ["publicKey"],
};

export type IntegrationUpdate = {
  /** Fields typed by the user; empty strings are ignored. */
  set: Record<string, string>;
  /** Fields the user emptied on purpose (only meaningful for public fields). */
  clear: string[];
};

/**
 * Merges an update into the saved credentials: a field left empty keeps its
 * saved value, so re-entering one key never wipes the others.
 */
export function mergeIntegration(
  saved: Record<string, string>,
  update: IntegrationUpdate,
): Record<string, string> {
  const next = { ...saved };
  for (const [key, value] of Object.entries(update.set)) {
    const v = value.trim();
    if (v !== "") next[key] = v;
  }
  for (const key of update.clear)
    if (!(key in update.set) || !update.set[key].trim()) delete next[key];
  return next;
}
