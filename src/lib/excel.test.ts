import { describe, expect, it } from "vitest";
import { exportWorkbook, importWorkbook } from "./excel";
import { blankRow, type Week } from "./sheet";

const roundTrip = async (week: Week) => {
  const blob = await exportWorkbook(week);
  return importWorkbook(await blob.arrayBuffer(), week.pmu === "khelo-india" ? "tracker" : "activity");
};

describe("Excel round trip", () => {
  it("keeps the tracker layout: merged components, dates, priorities and fills", async () => {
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
            blankRow({ task: "Review projects", days: 14, priority: "Critical", status: "Line one\nLine two" }),
            blankRow({ task: "Sessions", days: 8, priority: "High", status: "Done", highlight: "green" }),
            blankRow({ task: "Portal", dueDate: "2027-01-15", priority: "Medium", text: "red" }),
          ],
        },
        { id: "b", component: "Misc.", rows: [blankRow({ task: "NISG deployment" })] },
      ],
    });

    expect(result.weekOf).toBe("2026-11-20");
    expect(result.rowCount).toBe(4);
    expect(result.sections.map((s) => s.component)).toEqual(["Sports Infrastructure", "Misc."]);
    const [first, second, third] = result.sections[0].rows;
    expect(first).toMatchObject({ task: "Review projects", days: 14, priority: "Critical", dueDate: null });
    expect(first.status).toBe("Line one\nLine two");
    expect(second.highlight).toBe("green");
    expect(third).toMatchObject({ dueDate: "2027-01-15", text: "red" });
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
