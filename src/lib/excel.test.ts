import { describe, expect, it } from "vitest";
import { exportWorkbook, importWorkbook, viewWorkbook } from "./excel";
import { blankRow, type Week } from "./sheet";

const roundTrip = async (week: Week) => {
  const blob = await exportWorkbook(week);
  return importWorkbook(await blob.arrayBuffer(), week.pmu === "khelo-india" ? "tracker" : "activity");
};

describe("Excel round trip", () => {
  it("keeps the tracker layout: group headings, row components, the week, responsibility and fills", async () => {
    const result = await roundTrip({
      pmu: "khelo-india",
      weekOf: "2026-11-20",
      createdAt: "",
      updatedAt: "",
      updatedBy: "",
      sections: [
        {
          id: "a",
          component: "Sports Infrastructure",
          rows: [
            blankRow({ component: "Coaching camps", task: "Review projects", responsibility: "SAI Infra", status: "Line one\nLine two" }),
            blankRow({ task: "Sessions", status: "Done", highlight: "green" }),
            blankRow({ task: "Portal", text: "red", fills: { responsibility: "yellow" } }),
          ],
        },
        { id: "b", component: "Misc.", rows: [blankRow({ task: "NISG deployment" })] },
      ],
    });

    // The file shows the week, so reading it back gives that week's Monday.
    expect(result.weekOf).toBe("2026-11-16");
    expect(result.rowCount).toBe(4);
    expect(result.sections.map((s) => s.component)).toEqual(["Sports Infrastructure", "Misc."]);
    const [first, second, third] = result.sections[0].rows;
    expect(first).toMatchObject({ component: "Coaching camps", task: "Review projects", responsibility: "SAI Infra" });
    expect(first.status).toBe("Line one\nLine two");
    expect(second.highlight).toBe("green");
    expect(third).toMatchObject({ text: "red", fills: { responsibility: "yellow" } });
    expect(Object.keys(first).sort()).toEqual(Object.keys(blankRow()).sort());
  });

  it("shows a workbook on screen with its merged cells and colours", async () => {
    const blob = await exportWorkbook({
      pmu: "nsdf",
      weekOf: "2026-12-07",
      createdAt: "",
      updatedAt: "",
      updatedBy: "",
      sections: [{ id: "a", component: "Meetings", rows: [blankRow({ task: "Discussion", fills: { task: "orange" } })] }],
    });
    const [sheet] = await viewWorkbook(await blob.arrayBuffer());

    expect(sheet.kind).toBe("table");
    const cells = sheet.kind === "table" ? sheet.rows.flat() : [];
    const textOf = (cell: (typeof cells)[number]) => cell.paragraphs.flat().map((run) => run.text).join("");
    // The group's heading is one cell across the sheet.
    expect(cells.find((cell) => textOf(cell) === "Meetings")?.colSpan).toBeGreaterThan(1);
    expect(cells.find((cell) => textOf(cell) === "Discussion")?.fill).toBe("orange");
  });

  it("keeps the activity layout: group bands, row components, cell fills and bold phrases", async () => {
    const result = await roundTrip({
      pmu: "nsdf",
      weekOf: "2026-12-07",
      createdAt: "",
      updatedAt: "",
      updatedBy: "",
      sections: [
        {
          id: "a",
          component: "Meetings & Coordination",
          rows: [
            blankRow({ component: "CEO TOPS Meeting", task: "Discussion", status: "Held", nextSteps: "Minutes", fills: { nextSteps: "orange" } }),
          ],
        },
        {
          id: "b",
          component: "On-going Projects",
          rows: [blankRow({ component: "NHPC", task: "Weightlifting", nextSteps: "Second meeting on **27 December 2026** to plan" })],
        },
      ],
    });

    expect(result.weekOf).toBe("2026-12-07");
    expect(result.sections.map((s) => s.component)).toEqual(["Meetings & Coordination", "On-going Projects"]);
    const [meeting] = result.sections[0].rows;
    expect(meeting).toMatchObject({ component: "CEO TOPS Meeting", task: "Discussion", highlight: "none" });
    expect(meeting.fills).toEqual({ nextSteps: "orange" });
    expect(result.sections[1].rows[0].nextSteps).toBe("Second meeting on **27 December 2026** to plan");
  });
});
