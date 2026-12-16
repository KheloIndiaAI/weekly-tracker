import { describe, expect, it } from "vitest";
import { dateInTitle, mondayOf, parseLooseDate, uploadWeek, weekRange, weekToCarry } from "./dates";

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

describe("the weekly carry-over", () => {
  it("copies the latest earlier sheet once the calendar reaches a new week", () => {
    expect(weekToCarry(["2026-12-07", "2026-11-30"], "2026-12-16")).toBe("2026-12-07");
    // A sheet already made for a later week is not what this week starts from.
    expect(weekToCarry(["2026-12-21", "2026-12-07"], "2026-12-16")).toBe("2026-12-07");
  });

  it("does nothing when this week has a sheet or there is none to copy", () => {
    expect(weekToCarry(["2026-12-07"], "2026-12-11")).toBeNull();
    expect(weekToCarry(["2026-12-16"], "2026-12-14")).toBeNull();
    expect(weekToCarry([], "2026-12-16")).toBeNull();
    expect(weekToCarry(["2026-12-21"], "2026-12-16")).toBeNull();
  });
});
