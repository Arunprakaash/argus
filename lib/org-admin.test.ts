import { describe, expect, it } from "vitest";
import { grantsVisibleTo } from "./org-admin";

describe("grantsVisibleTo", () => {
  const members = [
    { id: "a", grants: { ws1: "admin", ws2: "viewer", secret: "viewer" } },
    { id: "b", grants: { secret: "admin" } },
    { id: "c", grants: {} },
  ];

  it("keeps only grants on workspaces the viewer can open", () => {
    expect(grantsVisibleTo(members, new Set(["ws1", "ws2"]))).toEqual([
      { id: "a", grants: { ws1: "admin", ws2: "viewer" } },
      { id: "b", grants: {} },
      { id: "c", grants: {} },
    ]);
  });

  it("keeps every member, even with no visible grants", () => {
    expect(grantsVisibleTo(members, new Set())).toHaveLength(members.length);
  });

  it("doesn't change the members it was given", () => {
    grantsVisibleTo(members, new Set(["ws1"]));
    expect(members[0].grants).toHaveProperty("secret");
  });
});
