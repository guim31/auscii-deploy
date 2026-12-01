import { describe, expect, it } from "vitest";
import { mergeIntegration } from "./integration-fields";

describe("mergeIntegration", () => {
  const saved = { apiKey: "secret", organizationId: "org-1" };

  it("keeps saved fields that were left empty", () => {
    expect(
      mergeIntegration(saved, { set: { apiKey: "", organizationId: "org-2" }, clear: [] }),
    ).toEqual({ apiKey: "secret", organizationId: "org-2" });
  });

  it("replaces a secret without touching the other fields", () => {
    expect(mergeIntegration(saved, { set: { apiKey: " new " }, clear: [] })).toEqual({
      apiKey: "new",
      organizationId: "org-1",
    });
  });

  it("removes a field only when it is explicitly cleared", () => {
    expect(mergeIntegration(saved, { set: {}, clear: ["organizationId"] })).toEqual({
      apiKey: "secret",
    });
  });

  it("an empty submission changes nothing", () => {
    expect(mergeIntegration(saved, { set: {}, clear: [] })).toEqual(saved);
  });
});
