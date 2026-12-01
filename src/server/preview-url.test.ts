import { describe, expect, it } from "vitest";
import { readPreviewToken, signPreviewPath } from "./preview-url";

const SECRET = "0".repeat(64);
const NOW = Date.UTC(2026, 11, 1);

function segment(path: string): string {
  return path.split("/")[3];
}

describe("preview capability URLs", () => {
  it("round-trips a signed release id", () => {
    const path = signPreviewPath("cmabc123", SECRET, NOW);
    expect(path).toMatch(/^\/api\/preview\/cmabc123~[a-z0-9]+~[\w-]+\/$/);
    expect(readPreviewToken(segment(path), SECRET, NOW)).toEqual({
      kind: "signed",
      releaseId: "cmabc123",
    });
  });

  it("rejects an expired, tampered or foreign signature", () => {
    const seg = segment(signPreviewPath("cmabc123", SECRET, NOW));
    expect(readPreviewToken(seg, SECRET, NOW + 13 * 3_600_000).kind).toBe("invalid");
    expect(readPreviewToken(seg.replace("cmabc123", "cmother9"), SECRET, NOW).kind).toBe("invalid");
    expect(readPreviewToken(seg, "1".repeat(64), NOW).kind).toBe("invalid");
  });

  it("keeps plain ids (cookie-authenticated) and rejects junk", () => {
    expect(readPreviewToken("cmabc123", SECRET, NOW)).toEqual({
      kind: "plain",
      releaseId: "cmabc123",
    });
    expect(readPreviewToken("../etc", SECRET, NOW).kind).toBe("invalid");
    expect(readPreviewToken("a~b", SECRET, NOW).kind).toBe("invalid");
  });
});
