import { describe, expect, it } from "vitest";
import { mondayOf, uploadWeek } from "./dates";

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
