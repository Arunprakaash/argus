import { describe, expect, it } from "vitest";
import { showTestCalls } from "./test-calls";

describe("showTestCalls", () => {
  it("hides test calls by default", () => {
    expect(showTestCalls({})).toBe(false);
    expect(showTestCalls({ q: "  ", status: "abandoned" })).toBe(false);
  });
  it("shows them when turned on or when searching by name", () => {
    expect(showTestCalls({ tests: "show" })).toBe(true);
    expect(showTestCalls({ q: "synthetic" })).toBe(true);
  });
});
