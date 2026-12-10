import { describe, expect, it } from "vitest";
import { dateInTitle, mondayOf, parseLooseDate, uploadWeek, weekRange } from "./dates";

describe("how a week is written", () => {
  it("is Monday to Friday of the week the date is in", () => {
    expect(weekRange("2026-12-07")).toBe("7 – 11 Dec 2026");
    expect(weekRange("2026-11-20")).toBe("16 – 20 Nov 2026");
    expect(weekRange("2026-11-30")).toBe("30 Nov – 4 Dec 2026");
    expect(weekRange("2026-12-28")).toBe("28 Dec 2026 – 1 Jan 2027");
  });

  it("is read back from files, alone or inside a title", () => {
    for (const week of ["2026-12-07", "2026-11-30", "2026-12-28"]) {
      expect(parseLooseDate(weekRange(week))).toBe(week);
      expect(dateInTitle(`Priority Activity List (${weekRange(week)})`, 2026)).toBe(week);
    }
  });

  it("still reads the titles of older files", () => {
    expect(dateInTitle("Priority Activity List (7th Dec to 11th Dec)", 2026)).toBe("2026-12-07");
  });
});

describe("the week an upload is saved as", () => {
  it("starts weeks on Monday, with Sunday at the end of one", () => {
    expect(["2026-12-07", "2026-12-10", "2026-12-13"].map(mondayOf)).toEqual(["2026-12-07", "2026-12-07", "2026-12-07"]);
    expect(mondayOf("2026-12-14")).toBe("2026-12-14");
  });

  it("is this week, reusing its sheet if there already is one under another day", () => {
    expect(uploadWeek(["2026-11-20"], "2026-12-10")).toBe("2026-12-07");
    expect(uploadWeek(["2026-12-09", "2026-11-20"], "2026-12-10")).toBe("2026-12-09");
  });
});
