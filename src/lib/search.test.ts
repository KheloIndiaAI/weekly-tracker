import { describe, expect, it } from "vitest";
import { matchesWords, searchSheets } from "./search";
import { blankRow } from "./sheet";
import type { PmuId } from "./users";

const entry = (pmu: PmuId, component: string, rows: ReturnType<typeof blankRow>[]) => ({
  pmu,
  latest: { pmu, weekOf: "2026-12-07", sections: [{ id: "s1", component, rows }], createdAt: "", updatedAt: "", updatedBy: "" },
});

describe("search", () => {
  it("needs every word, in any order, ignoring case and bold marks", () => {
    expect(matchesWords("Send the **DPR** to SAI", "sai dpr")).toBe(true);
    expect(matchesWords("Send the DPR", "dpr nsdf")).toBe(false);
    expect(matchesWords("anything", "  ")).toBe(true);
  });

  it("finds rows on every PMU's latest sheet, with where the words were found", () => {
    const entries = [
      entry("sgm", "Meetings", [blankRow({ component: "Council", status: "Minutes awaited" }), blankRow({ component: "Review" })]),
      entry("khelo-india", "Sports Infrastructure", [blankRow({ task: "Chase the minutes" })]),
      { pmu: "nsdf" as const, latest: null },
    ];
    expect(searchSheets(entries, "minutes").map((hit) => [hit.pmu, hit.serial, hit.title, hit.snippet])).toEqual([
      ["sgm", 1, "Council", "Minutes awaited"],
      ["khelo-india", 1, "Chase the minutes", "Chase the minutes"],
    ]);
    expect(searchSheets(entries, "meetings review")).toHaveLength(1);
    expect(searchSheets(entries, "")).toEqual([]);
  });
});
