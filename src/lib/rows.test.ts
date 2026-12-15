import { describe, expect, it } from "vitest";
import { duplicateRowsOps, evenSizes, moveRowsOps, sheetTextSize, shiftRowsOps, textSizeOps } from "./rows";
import { applyOp, BASE_SIZE, blankRow, invertOps, type Op, type Section } from "./sheet";

const row = (id: string) => ({ ...blankRow({ task: id }), id });
const make = (): Section[] => [
  { id: "g1", component: "One", rows: [row("a"), row("b"), row("c")] },
  { id: "g2", component: "Two", rows: [row("d"), row("e")] },
];
const shape = (sections: Section[]) => sections.map((s) => s.rows.map((r) => r.id).join("")).join("|");
const run = (sections: Section[], ops: Op[]) => ops.reduce(applyOp, sections);
const ids = (...list: string[]) => new Set(list);

describe("moving several rows", () => {
  it("drops them together, before or after a row, keeping their order", () => {
    const sheet = make();
    expect(shape(run(sheet, moveRowsOps(sheet, ids("c", "a"), { sectionId: "g2", rowId: "d", after: true })))).toBe("b|dace");
    expect(shape(run(sheet, moveRowsOps(sheet, ids("d", "e"), { sectionId: "g1", rowId: "b" })))).toBe("adebc|");
    expect(shape(run(sheet, moveRowsOps(sheet, ids("c"), { sectionId: "g1" })))).toBe("cab|de");
    expect(shape(run(sheet, moveRowsOps(sheet, ids("a", "c"), { sectionId: "g1", rowId: "c", after: true })))).toBe("bac|de");
  });

  it("does nothing when they are already there", () => {
    expect(moveRowsOps(make(), ids("a", "b"), { sectionId: "g1", rowId: "c" })).toEqual([]);
    expect(moveRowsOps(make(), ids("a"), { sectionId: "g1", rowId: "a", after: true })).toEqual([]);
  });

  it("steps them up and down, across groups", () => {
    const sheet = make();
    expect(shape(run(sheet, shiftRowsOps(sheet, ids("d", "e"), -1)))).toBe("abcde|");
    expect(shape(run(sheet, shiftRowsOps(sheet, ids("b", "c"), 1)))).toBe("a|bcde");
    expect(shape(run(sheet, shiftRowsOps(sheet, ids("b", "c"), -1)))).toBe("bca|de");
    expect(shiftRowsOps(sheet, ids("a", "b"), -1)).toEqual([]);
  });

  it("undoes in one go", () => {
    const sheet = make();
    const ops = moveRowsOps(sheet, ids("a", "d"), { sectionId: "g2", rowId: "e", after: true });
    expect(shape(run(run(sheet, ops), invertOps(sheet, ops)))).toBe(shape(sheet));
  });

  it("copies each row under itself", () => {
    const sheet = make();
    const next = run(sheet, duplicateRowsOps(sheet, ids("a", "e")));
    expect(next.map((s) => s.rows.map((r) => r.task).join(""))).toEqual(["aabc", "dee"]);
  });
});

describe("the sheet's text size", () => {
  const cells = ["task", "status"] as const;

  it("sizes every cell alike and keeps the other formatting", () => {
    const sheet = make();
    sheet[0].rows[0].formats = { task: { size: 20, bold: true } };
    const bigger = run(sheet, textSizeOps(sheet, cells, 16));
    expect(bigger.flatMap((s) => s.rows).every((r) => r.formats?.task?.size === 16 && r.formats.status?.size === 16)).toBe(true);
    expect(bigger[0].rows[0].formats?.task?.bold).toBe(true);
    expect(sheetTextSize(bigger, cells)).toBe(16);

    const usual = run(bigger, textSizeOps(bigger, cells, BASE_SIZE));
    expect(usual[0].rows[0].formats).toEqual({ task: { bold: true } });
    expect(sheetTextSize(usual, cells)).toBe(BASE_SIZE);
    expect(textSizeOps(usual, cells, BASE_SIZE)).toEqual([]);
  });

  it("shows a cell that was sized on its own at the size of the rest", () => {
    const sheet = make();
    sheet[0].rows[0].formats = { task: { size: 20, italic: true } };
    expect(sheetTextSize(sheet, cells)).toBe(BASE_SIZE);
    expect(evenSizes(sheet, cells)[0].rows[0].formats).toEqual({ task: { italic: true } });
  });
});
