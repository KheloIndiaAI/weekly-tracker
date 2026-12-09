import { describe, expect, it } from "vitest";
import { applyOp, blankRow, carryForward, dueDateOf, dueTone, isDone, weekStats, type Section } from "./sheet";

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

describe("dates", () => {
  it("works out the completion date the way the sheet's formula does", () => {
    expect(dueDateOf({ days: 14, dueDate: null }, "2026-11-20")).toBe("2026-12-03");
    expect(dueDateOf({ days: 14, dueDate: "2027-01-15" }, "2026-11-20")).toBe("2027-01-15");
    expect(dueDateOf({ days: null, dueDate: null }, "2026-11-20")).toBeNull();
  });

  it("marks overdue rows unless they are done", () => {
    const row = blankRow({ days: 1 });
    expect(dueTone(row, "2026-11-20", "2026-11-25")).toBe("overdue");
    expect(dueTone({ ...row, status: "Done" }, "2026-11-20", "2026-11-25")).toBe("done");
    expect(dueTone({ ...row, days: 30 }, "2026-11-20", "2026-11-25")).toBe("later");
  });

  it("treats a green row or a Done status as finished", () => {
    expect(isDone({ highlight: "green", status: "" })).toBe(true);
    expect(isDone({ highlight: "none", status: "Completed on 3 Dec" })).toBe(true);
    expect(isDone({ highlight: "none", status: "Not done yet" })).toBe(false);
  });
});

describe("carryForward", () => {
  it("keeps due dates and turns day counts into days left", () => {
    const sections: Section[] = [
      {
        id: "s",
        component: "X",
        rows: [blankRow({ days: 14 }), blankRow({ days: 5, status: "Done" }), blankRow({ dueDate: "2027-01-15" })],
      },
    ];
    const next = carryForward(sections, "2026-11-20", "2026-11-27", false);
    expect(next[0].rows[0].days).toBe(7);
    expect(dueDateOf(next[0].rows[0], "2026-11-27")).toBe("2026-12-03");
    expect(next[0].rows[2].dueDate).toBe("2027-01-15");
    expect(carryForward(sections, "2026-11-20", "2026-11-27", true)[0].rows).toHaveLength(2);
  });
});

it("counts open work by priority", () => {
  const sections: Section[] = [
    {
      id: "s",
      component: "X",
      rows: [
        blankRow({ priority: "Critical", days: 1 }),
        blankRow({ priority: "High", days: 30 }),
        blankRow({ priority: "Critical", highlight: "green" }),
      ],
    },
  ];
  expect(weekStats({ sections, weekOf: "2026-11-20" }, "2026-11-25")).toEqual({
    total: 3,
    done: 1,
    overdue: 1,
    open: { Critical: 1, High: 1, Medium: 0, Low: 0 },
  });
});
