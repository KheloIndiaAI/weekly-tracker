// Notifications. A PMU hears what the super admin has done on its sheet; the super admin hears what the PMUs comment.
import { isDone, type FillCell, type Week } from "./sheet";
import { rowTitle } from "./tracking";
import { ADMIN_COMMENT_NAME, PMUS, type PmuId } from "./users";

export type NoticeKind = "priority" | "comment" | "followup";

/** A notification as it is stored. */
export interface NoticeRecord {
  id: string;
  /** The sheet it is about. */
  pmu: PmuId;
  kind: NoticeKind;
  rowId: string;
  /** Set for comments, which belong to one week's sheet. */
  weekOf: string | null;
  cell: FillCell | null;
  body: string;
  createdAt: string;
  /** The bell's alert counts the ones not yet seen. Each stays in the list until dismissed. */
  seen: boolean;
}

/** A notification with the task it is about, ready to show. */
export interface Notice extends NoticeRecord {
  weekOf: string;
  sectionId: string;
  /** The component or group the task is in. */
  group: string;
  title: string;
}

/**
 * Adds each notification's task, keeping the order given. `weeks` holds the PMU's latest sheet first, then any
 * older ones that have comments. A notification whose task has gone is dropped, as is a priority already done.
 */
export function toNotices(records: NoticeRecord[], weeks: Pick<Week, "pmu" | "weekOf" | "sections">[]): Notice[] {
  return records.flatMap((record) => {
    // A comment stays with its own week; priorities and notes follow the task to the latest one.
    const week = record.kind === "comment" ? weeks.find((w) => w.weekOf === record.weekOf) : weeks[0];
    if (!week) return [];
    for (const section of week.sections) {
      const row = section.rows.find((r) => r.id === record.rowId);
      if (!row) continue;
      if (record.kind === "priority" && isDone(row)) return [];
      return [{ ...record, weekOf: week.weekOf, sectionId: section.id, group: section.component, title: rowTitle(row, PMUS[week.pmu].layout) }];
    }
    return [];
  });
}

const PMU_LABEL: Record<NoticeKind, string> = {
  priority: "Marked as a priority",
  comment: `${ADMIN_COMMENT_NAME} commented`,
  followup: "Admin's note",
};

/** The heading of a notification. The super admin's are all comments, so they say which PMU wrote. */
export const noticeLabel = (notice: Pick<NoticeRecord, "kind" | "pmu">, forAdmin: boolean): string =>
  forAdmin ? `${PMUS[notice.pmu].name} commented` : PMU_LABEL[notice.kind];
