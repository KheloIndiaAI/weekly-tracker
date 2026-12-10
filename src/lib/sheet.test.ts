import { describe, expect, it } from "vitest";
import { applyOp, blankRow, carryForward, cleanRow, isDone, weekStats, type Row, type Section } from "./sheet";

const make = (): Section[] => [
  { id: "s1", component: "Infra", rows: [blankRow({ task: "a" }), blankRow({ task: "b" })] },
  { id: "s2", component: "TID", rows: [blankRow({ task: "c" })] },
];

describe("applyOp", () => {
  it("adds, updates, moves and deletes rows", () => {
    let sections = make();
    const row = blankRow({ task: "new" });
    sections = applyOp(sections, { type: "addRow", sectionId: "s2", index: 0, row });
    expect(sections[1].rows.map((r) => r.task)).toEqual(["new", "c"]);

    sections = applyOp(sections, { type: "updateRow", rowId: row.id, patch: { status: "Done" } });
    expect(sections[1].rows[0].status).toBe("Done");

    sections = applyOp(sections, { type: "moveRow", rowId: row.id, sectionId: "s1", index: 1 });
    expect(sections[0].rows.map((r) => r.task)).toEqual(["a", "new", "b"]);
    expect(sections[1].rows.map((r) => r.task)).toEqual(["c"]);

    sections = applyOp(sections, { type: "deleteRow", rowId: row.id });
    expect(sections[0].rows.map((r) => r.task)).toEqual(["a", "b"]);
  });

  it("ignores edits to things that no longer exist", () => {
    const sections = make();
    expect(applyOp(sections, { type: "updateRow", rowId: "gone", patch: { task: "x" } })).toEqual(sections);
    expect(applyOp(sections, { type: "moveRow", rowId: sections[0].rows[0].id, sectionId: "gone", index: 0 })).toBe(
      sections
    );
  });

  it("does not add the same row twice when an edit is retried", () => {
    const row = blankRow();
    const once = applyOp(make(), { type: "addRow", sectionId: "s1", index: 0, row });
    expect(applyOp(once, { type: "addRow", sectionId: "s1", index: 0, row })).toBe(once);
  });

  it("adds, renames, moves and deletes sections", () => {
    let sections = make();
    sections = applyOp(sections, { type: "addSection", index: 99, section: { id: "s3", component: "Misc", rows: [] } });
    sections = applyOp(sections, { type: "updateSection", sectionId: "s3", component: "Misc." });
    sections = applyOp(sections, { type: "moveSection", sectionId: "s3", index: 0 });
    expect(sections.map((s) => s.component)).toEqual(["Misc.", "Infra", "TID"]);
    sections = applyOp(sections, { type: "deleteSection", sectionId: "s1" });
    expect(sections.map((s) => s.id)).toEqual(["s3", "s2"]);
  });
});

it("treats a green row or a Done status as finished", () => {
  expect(isDone({ highlight: "green", status: "" })).toBe(true);
  expect(isDone({ highlight: "none", status: "Completed on 3 Dec" })).toBe(true);
  expect(isDone({ highlight: "none", status: "Not done yet" })).toBe(false);
});

describe("carryForward", () => {
  it("copies every row, or leaves out finished ones", () => {
    const sections: Section[] = [{ id: "s", component: "X", rows: [blankRow({ task: "open" }), blankRow({ task: "finished", status: "Done" })] }];
    expect(carryForward(sections, false)[0].rows.map((r) => r.task)).toEqual(["open", "finished"]);
    expect(carryForward(sections, true)[0].rows.map((r) => r.task)).toEqual(["open"]);
  });
});

describe("cleanRow", () => {
  it("drops fields and cell colours the sheet no longer has, and keeps the rest", () => {
    const stored = { ...blankRow({ task: "t", fills: { task: "red" } }), extra: 3, fills: { task: "red", gone: "blue" } } as unknown as Row;
    const clean = cleanRow(stored);
    expect(clean).toEqual({ ...blankRow({ task: "t", fills: { task: "red" } }), id: stored.id });
    expect("extra" in clean).toBe(false);
  });
});

it("counts rows and finished rows", () => {
  const sections: Section[] = [{ id: "s", component: "X", rows: [blankRow(), blankRow(), blankRow({ highlight: "green" })] }];
  expect(weekStats({ sections })).toEqual({ total: 3, done: 1 });
});
