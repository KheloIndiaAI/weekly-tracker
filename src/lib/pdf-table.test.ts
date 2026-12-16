import { describe, expect, it } from "vitest";
import { buildSections } from "./import-rows";
import { readTable, type Glyph, type PageContent } from "./pdf-table";

/** Characters of `text` starting at x on a baseline, 5 points wide each. */
const text = (value: string, x: number, y: number, bold = false): Glyph[] =>
  [...value].map((ch, i) => ({ ch, x: x + i * 5, w: 5, y, size: 10, bold, color: "000000", cx: x + i * 5 + 2.5, cy: y - 3 }));

// Columns: S.No, Component, Task, Status.
const X = [0, 40, 140, 340, 500];

/** A ruled page. `rows` are the border positions; `componentRows` those drawn in the Component column. */
function page(rows: number[], componentRows: number[], glyphs: Glyph[]): PageContent {
  return {
    glyphs,
    down: X.map((at) => ({ at, from: rows[0], to: rows[rows.length - 1] })),
    across: rows.flatMap((at) => [
      { at, from: X[0], to: X[1] },
      { at, from: X[2], to: X[4] },
      ...(componentRows.includes(at) ? [{ at, from: X[1], to: X[2] }] : []),
    ]),
    fills: [],
  };
}

const header = [...text("S.No.", 5, 15), ...text("Component", 45, 15), ...text("Task", 145, 15), ...text("Status", 345, 15)];

describe("readTable", () => {
  it("joins a merged component cell cut by a page break, and wrapped lines inside a cell", () => {
    const first = page(
      [0, 20, 60],
      // The cell carries on to the next page, so it has no bottom border here.
      [0, 20],
      [
        ...header,
        ...text("1", 5, 35),
        ...text("Review the pending project proposals", 145, 35),
        ...text("today", 145, 47),
        ...text("Held", 345, 35),
      ]
    );
    const second = page([0, 20, 40], [40], [...text("Training", 45, 15), ...text("2", 5, 15), ...text("Send letter", 145, 15), ...text("Sent", 345, 15), ...text("3", 5, 35), ...text("Follow up", 145, 35)]);

    const table = readTable([first, second], "tracker")!;
    const { sections } = buildSections(table.rows, "tracker");

    expect(sections.map((s) => [s.component, s.rows.map((r) => r.task)])).toEqual([
      ["Training", ["Review the pending project proposals today", "Send letter", "Follow up"]],
    ]);
    expect(table.warnings).toEqual(["No Responsibility or Next Steps column was found. If the table is split across pages sideways, put all its columns on one page."]);
  });

  it("reads a row cut in two by a page break, where neither page draws a line at the cut", () => {
    // Borders run down to 80, but the last line across is at 40.
    const first = page([0, 20, 40], [0, 20, 40], [...header, ...text("1", 5, 35), ...text("Done", 145, 35), ...text("2", 5, 55), ...text("Review the", 145, 55)]);
    first.down = first.down.map((line) => ({ ...line, to: 80 }));
    // And on the next page they start at 0, with the first line across at 20.
    const second = page([20, 40], [20, 40], [...text("proposals", 145, 15), ...text("3", 5, 35), ...text("Send letter", 145, 35)]);
    second.down = second.down.map((line) => ({ ...line, from: 0 }));

    const { sections } = buildSections(readTable([first, second], "tracker")!.rows, "tracker");

    expect(sections.flatMap((s) => s.rows.map((r) => r.task))).toEqual(["Done", "Review the proposals", "Send letter"]);
  });

  it("finds a header with no line above it", () => {
    const content = page([20, 40], [20, 40], [...text("S.No.", 5, 15), ...text("Task", 145, 15), ...text("Status", 345, 15), ...text("1", 5, 35), ...text("Send letter", 145, 35)]);
    content.down = content.down.map((line) => ({ ...line, from: 0 }));

    const rows = readTable([content], "tracker")!.rows;

    expect(rows.map((r) => r.cells.task?.text)).toEqual(["Send letter"]);
  });

  it("reads a heading across the table as a group, keeping new lines and bold words", () => {
    const content = page(
      [0, 20, 40, 80],
      [0, 20, 40, 80],
      [
        ...header,
        ...text("On-going Projects", 150, 35),
        ...text("NHPC", 45, 55),
        ...text("Done:", 145, 55),
        ...text("next", 175, 55, true),
        ...text("Second line", 145, 67),
      ]
    );
    // The heading is one cell: no borders between the columns beside it.
    content.down = content.down.flatMap((line) =>
      line.at === X[0] || line.at === X[4] ? [line] : [{ at: line.at, from: 0, to: 20 }, { at: line.at, from: 40, to: 80 }]
    );

    const { sections } = buildSections(readTable([content], "activity")!.rows, "activity");

    expect(sections.map((s) => s.component)).toEqual(["On-going Projects"]);
    expect(sections[0].rows[0]).toMatchObject({ component: "NHPC", task: "Done: **next**\nSecond line" });
  });

  it("takes a tracker's component names from headings when it has no Component column", () => {
    const content = page(
      [0, 20, 40, 60],
      [0, 20, 40, 60],
      [...text("S.No.", 5, 15), ...text("Task", 145, 15), ...text("Status", 345, 15), ...text("Talent Development", 150, 35), ...text("1", 5, 55), ...text("Send letter", 145, 55), ...text("Sent", 345, 55)]
    );
    // The heading is one cell: no borders between the columns beside it.
    content.down = content.down.flatMap((line) =>
      line.at === X[0] || line.at === X[4] ? [line] : [{ at: line.at, from: 0, to: 20 }, { at: line.at, from: 40, to: 60 }]
    );

    const table = readTable([content], "tracker")!;

    expect(buildSections(table.rows, "tracker").sections.map((s) => [s.component, s.rows.map((r) => r.task)])).toEqual([["Talent Development", ["Send letter"]]]);
    expect(table.warnings.join()).not.toContain("Component");
  });

  it("finds nothing without a header row", () => {
    expect(readTable([page([0, 20], [0, 20], text("Just a letter", 45, 15))], "tracker")).toBeNull();
  });
});
