import { describe, expect, it } from "vitest";
import { blankRow, type Week } from "./sheet";
import { byUrgency, cadenceOf, followupLists, isDueForFollowup, nextAfterDone, recentlyUpdated, sectionsOf, trackedItems, type Entry, type Followup } from "./tracking";

const today = "2026-12-10";

const week = (pmu: "khelo-india" | "sgm", rows: ReturnType<typeof blankRow>[], weekOf = "2026-12-07"): Week => ({
  pmu,
  weekOf,
  sections: [{ id: "s1", component: "Section one", rows }],
  createdAt: "",
  updatedAt: "",
  updatedBy: "",
});
const entry = (latest: Week): Entry => ({ pmu: latest.pmu, weekCount: 1, latest, openComments: 0 });
const items = (rows: ReturnType<typeof blankRow>[], followups: Followup[] = []) => trackedItems([entry(week("khelo-india", rows))], followups, today);
const follow = (rowId: string, over: Partial<Followup> = {}): Followup => ({ pmu: "khelo-india", rowId, cadence: null, nextOn: null, note: "", lastAt: null, lastBy: null, ...over });

describe("timelines", () => {
  it("works out the due date, days left and tone for each item", () => {
    const [late, soon, later, none, done] = items([
      blankRow({ task: "late", dueDate: "2026-12-08" }),
      blankRow({ task: "soon", dueDate: "2026-12-12" }),
      blankRow({ task: "later", dueDate: "2026-12-30" }),
      blankRow({ task: "none" }),
      blankRow({ task: "done", dueDate: "2026-12-01", highlight: "green" }),
    ]);
    expect([late.tone, late.daysLeft]).toEqual(["overdue", -2]);
    expect([soon.tone, soon.daysLeft]).toEqual(["soon", 2]);
    expect(later.tone).toBe("later");
    expect([none.tone, none.due]).toEqual(["none", null]);
    expect(done.tone).toBe("done");
  });

  it("counts days from the week's date when a row has days, not a fixed date", () => {
    const [item] = items([blankRow({ task: "x", days: 5 })]);
    expect(item.due).toBe("2026-12-11");
    expect(item.daysLeft).toBe(1);
  });
});

describe("follow-up cadence", () => {
  it("is daily for critical, overdue or soon-due items and weekly for the rest", () => {
    const [critical, overdue, soon, later, none] = items([
      blankRow({ priority: "Critical", dueDate: "2027-02-01" }),
      blankRow({ dueDate: "2026-12-01" }),
      blankRow({ dueDate: "2026-12-11" }),
      blankRow({ dueDate: "2027-01-20", priority: "High" }),
      blankRow({}),
    ]);
    expect([critical, overdue, soon, later, none].map(cadenceOf)).toEqual(["daily", "daily", "daily", "weekly", "weekly"]);
  });

  it("lets the admin override it, and finished items are never followed up", () => {
    const rows = [blankRow({ dueDate: "2026-12-01" }), blankRow({ highlight: "green" })];
    const [a, b] = items(rows, [follow(rows[0].id, { cadence: "weekly" }), follow(rows[1].id, { cadence: "daily" })]);
    expect(cadenceOf(a)).toBe("weekly");
    expect(cadenceOf(b)).toBe("off");
  });

  it("is due when never followed up, then again one cadence later, or on the date the admin chose", () => {
    const row = blankRow({ dueDate: "2026-12-01" });
    const at = (f?: Partial<Followup>) => isDueForFollowup(items([row], f ? [follow(row.id, f)] : [])[0], today);
    expect(at()).toBe(true);
    expect(at({ lastAt: "2026-12-10T05:00:00Z" })).toBe(false);
    expect(at({ lastAt: "2026-12-09T05:00:00Z" })).toBe(true);
    expect(at({ lastAt: "2026-12-09T05:00:00Z", nextOn: "2026-12-12" })).toBe(false);
    expect(at({ lastAt: "2026-12-01T05:00:00Z", nextOn: "2026-12-10" })).toBe(true);
    expect(nextAfterDone("daily", today)).toBe("2026-12-11");
    expect(nextAfterDone("weekly", today)).toBe("2026-12-17");
    expect(nextAfterDone("off", today)).toBeNull();
  });
});

describe("lists", () => {
  it("puts due items on the daily or weekly list, most urgent first, and tracks items with no timeline", () => {
    const rows = [
      blankRow({ task: "weekly one", dueDate: "2027-02-01" }),
      blankRow({ task: "overdue", dueDate: "2026-12-01" }),
      blankRow({ task: "critical", priority: "Critical", dueDate: "2027-03-01" }),
      blankRow({ task: "done", highlight: "green" }),
      blankRow({ task: "handled today", dueDate: "2026-12-02" }),
      blankRow({ task: "no date" }),
    ];
    const lists = followupLists(items(rows, [follow(rows[4].id, { lastAt: "2026-12-10T04:00:00Z" })]), today);
    expect(lists.daily.map((i) => i.title)).toEqual(["overdue", "critical"]);
    expect(lists.weekly.map((i) => i.title)).toEqual(["weekly one", "no date"]);
    expect(lists.upToDate.map((i) => i.title)).toEqual(["handled today"]);
    expect(lists.noTimeline.map((i) => i.title)).toEqual(["no date"]);
  });

  it("orders items overdue, then soon, then later, then undated, finished last", () => {
    const rows = [blankRow({ task: "done", highlight: "green" }), blankRow({ task: "none" }), blankRow({ task: "later", dueDate: "2027-01-01" }), blankRow({ task: "overdue", dueDate: "2026-12-01" })];
    expect(items(rows).sort(byUrgency).map((i) => i.title)).toEqual(["overdue", "later", "none", "done"]);
  });
});

describe("what the PMUs changed", () => {
  it("lists the most recently saved items first, and ignores items never stamped", () => {
    const rows = [
      blankRow({ task: "old", updatedAt: "2026-12-01T10:00:00Z" }),
      blankRow({ task: "never" }),
      blankRow({ task: "new", updatedAt: "2026-12-10T10:00:00Z" }),
    ];
    expect(recentlyUpdated(items(rows), 5).map((i) => i.title)).toEqual(["new", "old"]);
  });

  it("summarises each section of each PMU", () => {
    const rows = [blankRow({ dueDate: "2026-12-01" }), blankRow({ dueDate: "2026-12-11" }), blankRow({ highlight: "green" }), blankRow({})];
    const [s] = sectionsOf(items(rows));
    expect(s).toMatchObject({ pmu: "khelo-india", total: 4, done: 1, overdue: 1, dueSoon: 1, noTimeline: 1 });
  });
});
