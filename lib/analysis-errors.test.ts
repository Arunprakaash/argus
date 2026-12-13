import { describe, expect, it } from "vitest";
import { readableError } from "./analysis-errors";

describe("readableError", () => {
  it("explains a provider rate limit without its account details", () => {
    const raw = "Error: 429 Rate limit reached for model `openai/gpt-oss-20b` in organization `org_01hres5xgseb0rabz2es0yz5zh` service tier `on_demand` on tokens per minute (TPM): Limit 8000, Used 7623, Requested 858.";
    const out = readableError(raw);
    expect(out).toMatch(/rate limit/);
    expect(out).not.toMatch(/org_|8000/);
  });

  it("falls back to the first sentence, with ids and masked secrets removed", () => {
    expect(readableError("Error: bad thing for org_abc123 with key sk-****************. More detail here.")).toBe("Error: bad thing for … with key sk-….");
  });

  it("handles an empty error", () => {
    expect(readableError(null)).toBe("Unknown error.");
  });
});
