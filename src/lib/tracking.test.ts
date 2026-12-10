import { describe, expect, it } from "vitest";
import { blankRow, type Week } from "./sheet";
import { byUrgency, cadenceOf, followupLists, isDueForFollowup, nextAfterDone, sectionsOf, trackedItems, type Entry, type Followup } from "./tracking";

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
const items = (rows: ReturnType<typeof blankRow>[], followups: Followup[] = []) => trackedItems([entry(week("khelo-india", rows))], followups);
const follow = (rowId: string, over: Partial<Followup> = {}): Followup => ({ pmu: "khelo-india", rowId, cadence: null, nextOn: null, note: "", lastAt: null, lastBy: null, ...over });

describe("follow-up cadence", () => {
  it("is weekly unless the admin chooses otherwise, and finished items are never followed up", () => {
    const rows = [blankRow({}), blankRow({}), blankRow({ highlight: "green" })];
    const [plain, daily, done] = items(rows, [follow(rows[1].id, { cadence: "daily" }), follow(rows[2].id, { cadence: "daily" })]);
    expect([plain, daily, done].map(cadenceOf)).toEqual(["weekly", "daily", "off"]);
  });

  it("is due when never followed up, then again one cadence later, or on the date the admin chose", () => {
    const row = blankRow({});
    const at = (f?: Partial<Followup>) => isDueForFollowup(items([row], f ? [follow(row.id, f)] : [])[0], today);
    expect(at()).toBe(true);
    expect(at({ lastAt: "2026-12-10T05:00:00Z", cadence: "daily" })).toBe(false);
    expect(at({ lastAt: "2026-12-09T05:00:00Z", cadence: "daily" })).toBe(true);
    expect(at({ lastAt: "2026-12-09T05:00:00Z" })).toBe(false);
    expect(at({ lastAt: "2026-12-03T05:00:00Z" })).toBe(true);
    expect(at({ lastAt: "2026-12-09T05:00:00Z", nextOn: "2026-12-12" })).toBe(false);
    expect(at({ lastAt: "2026-12-01T05:00:00Z", nextOn: "2026-12-10" })).toBe(true);
    expect(nextAfterDone("daily", today)).toBe("2026-12-11");
    expect(nextAfterDone("weekly", today)).toBe("2026-12-17");
    expect(nextAfterDone("off", today)).toBeNull();
  });
});

describe("lists", () => {
  it("puts due items on the daily or weekly list and the rest on up to date or paused", () => {
    const rows = [
      blankRow({ task: "weekly one" }),
      blankRow({ task: "daily one" }),
      blankRow({ task: "done", highlight: "green" }),
      blankRow({ task: "handled today" }),
      blankRow({ task: "paused" }),
      blankRow({ task: "weekly two" }),
    ];
    const lists = followupLists(
      items(rows, [follow(rows[1].id, { cadence: "daily" }), follow(rows[3].id, { lastAt: "2026-12-10T04:00:00Z" }), follow(rows[4].id, { cadence: "off" })]),
      today
    );
    expect(lists.daily.map((i) => i.title)).toEqual(["daily one"]);
    expect(lists.weekly.map((i) => i.title)).toEqual(["weekly one", "weekly two"]);
    expect(lists.upToDate.map((i) => i.title)).toEqual(["handled today"]);
    expect(lists.paused.map((i) => i.title)).toEqual(["paused"]);
  });

  it("orders open items first, by the admin's next follow-up date, then in sheet order", () => {
    const rows = [blankRow({ task: "done", highlight: "green" }), blankRow({ task: "later" }), blankRow({ task: "plain" }), blankRow({ task: "sooner" })];
    const follows = [follow(rows[1].id, { nextOn: "2026-12-20" }), follow(rows[3].id, { nextOn: "2026-12-12" })];
    expect(items(rows, follows).sort(byUrgency).map((i) => i.title)).toEqual(["plain", "sooner", "later", "done"]);
  });
});

describe("section summaries", () => {
  it("summarises each section of each PMU", () => {
    const rows = [blankRow({}), blankRow({}), blankRow({ highlight: "green" }), blankRow({})];
    const [s] = sectionsOf(items(rows));
    expect(s).toEqual({ key: "khelo-india:s1", pmu: "khelo-india", sectionId: "s1", section: "Section one", total: 4, done: 1 });
  });
});
