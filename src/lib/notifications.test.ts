import { describe, expect, it } from "vitest";
import { noticeLabel, toNotices, type NoticeKind, type NoticeRecord } from "./notifications";
import { blankRow } from "./sheet";

const open = blankRow({ task: "Send letter" });
const finished = blankRow({ task: "Portal update", status: "Done" });
const latest = { pmu: "khelo-india" as const, weekOf: "2026-12-07", sections: [{ id: "s1", component: "Talent", rows: [open, finished] }] };
const older = { ...latest, weekOf: "2026-11-30" };

const record = (kind: NoticeKind, rowId: string, weekOf: string | null = null): NoticeRecord => ({
  id: `${kind}-${rowId}`,
  pmu: "khelo-india",
  kind,
  rowId,
  weekOf,
  cell: null,
  body: "",
  createdAt: "2026-12-08T00:00:00Z",
  seen: false,
});

describe("toNotices", () => {
  it("names the task, keeping a comment on its own week and the rest on the latest", () => {
    const notices = toNotices([record("comment", open.id, "2026-11-30"), record("priority", open.id)], [latest, older]);
    expect(notices.map((n) => [n.title, n.group, n.sectionId, n.weekOf])).toEqual([
      ["Send letter", "Talent", "s1", "2026-11-30"],
      ["Send letter", "Talent", "s1", "2026-12-07"],
    ]);
  });

  it("drops a finished priority but keeps a comment on a finished task", () => {
    const notices = toNotices([record("priority", finished.id), record("comment", finished.id, "2026-12-07")], [latest]);
    expect(notices.map((n) => n.kind)).toEqual(["comment"]);
  });

  it("tells the super admin which PMU commented", () => {
    expect(noticeLabel(record("comment", open.id), true)).toBe("Khelo India commented");
    expect(noticeLabel(record("comment", open.id), false)).toBe("JS commented");
  });

  it("drops notifications whose task or week has gone", () => {
    expect(toNotices([record("followup", "gone"), record("comment", open.id, "2026-11-23")], [latest])).toEqual([]);
    expect(toNotices([record("priority", open.id)], [])).toEqual([]);
  });
});
