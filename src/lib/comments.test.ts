import { describe, expect, it } from "vitest";
import { indexComments, type Comment } from "./comments";

const comment = (rowId: string, resolved = false): Comment => ({
  id: `${rowId}-${resolved}`,
  rowId,
  body: "x",
  author: "JS",
  createdAt: "2026-12-07T00:00:00.000Z",
  resolvedAt: resolved ? "2026-12-08T00:00:00.000Z" : null,
  resolvedBy: resolved ? "SGM" : null,
});

describe("indexComments", () => {
  it("keeps every commented row, and counts only the open comments", () => {
    const index = indexComments([comment("a"), comment("a", true), comment("b", true)]);
    expect([...index.rows]).toEqual(["a", "b"]);
    expect([...index.openByRow]).toEqual([["a", 1]]);
  });
});
