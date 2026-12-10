// Tracking for the super admin: every item on the PMUs' latest sheets, with its timeline, who last touched it, and when it
// is next to be followed up. Daily and weekly follow-up lists come from here.
import { addDays, daysBetween } from "./dates";
import { dueDateOf, isDone, type DueTone, type Priority, type Row, type Section, type Week } from "./sheet";
import { PMU_IDS, PMUS, type PmuId } from "./users";

export type Cadence = "daily" | "weekly" | "off";

/** What the admin has set for an item. Anything left empty is worked out. */
export interface Followup {
  pmu: PmuId;
  rowId: string;
  cadence: Cadence | null;
  nextOn: string | null;
  note: string;
  lastAt: string | null;
  lastBy: string | null;
  /** Earlier follow-ups that came with a note, newest first. Only sent to the PMU the item belongs to. */
  history?: { at: string; note: string }[];
}

export interface FollowupLogEntry {
  id: string;
  at: string;
  by: string;
  note: string;
}

export interface Entry {
  pmu: PmuId;
  weekCount: number;
  latest: Week | null;
  openComments: number;
}

/** An item as the admin sees it, across all three PMUs. */
export interface TrackedItem {
  key: string;
  pmu: PmuId;
  weekOf: string;
  sectionId: string;
  section: string;
  rowId: string;
  /** Position in its PMU's sheet, as the PMU numbers it. */
  serial: number;
  title: string;
  detail: string;
  owner: string;
  responsibility: string;
  priority: Priority | null;
  due: string | null;
  /** Days from today to the due date: negative once overdue. */
  daysLeft: number | null;
  tone: DueTone;
  done: boolean;
  status: string;
  nextSteps: string;
  /** When the PMU last saved a change to this item, or null for items saved before this was tracked. */
  updatedAt: string | null;
  follow: Followup | null;
}

const clip = (text: string, max: number) => {
  const one = text.replace(/\s+/g, " ").replace(/\*\*/g, "").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

function toneOf(row: Row, due: string | null, daysLeft: number | null): DueTone {
  if (isDone(row)) return "done";
  if (!due || daysLeft === null) return "none";
  if (daysLeft < 0) return "overdue";
  return daysLeft <= 3 ? "soon" : "later";
}

export function trackedItems(entries: Entry[], followups: Followup[], today: string): TrackedItem[] {
  const follows = new Map(followups.map((f) => [`${f.pmu}:${f.rowId}`, f]));
  const items: TrackedItem[] = [];
  for (const { pmu, latest } of entries) {
    if (!latest) continue;
    const tracker = PMUS[pmu].layout === "tracker";
    let serial = 0;
    for (const section of latest.sections as Section[]) {
      for (const row of section.rows) {
        serial++;
        const due = dueDateOf(row, latest.weekOf);
        const daysLeft = due ? daysBetween(today, due) : null;
        const key = `${pmu}:${row.id}`;
        items.push({
          key,
          pmu,
          weekOf: latest.weekOf,
          sectionId: section.id,
          section: section.component || "(no group)",
          rowId: row.id,
          serial,
          // Activity sheets name the activity in its component column; the tracker's rows are described by their task.
          title: clip(tracker ? row.task : row.component || row.task, 140),
          detail: tracker ? "" : clip(row.task, 220),
          owner: row.owner,
          responsibility: row.responsibility,
          priority: row.priority,
          due,
          daysLeft,
          tone: toneOf(row, due, daysLeft),
          done: isDone(row),
          status: row.status,
          nextSteps: row.nextSteps,
          updatedAt: row.updatedAt ?? null,
          follow: follows.get(key) ?? null,
        });
      }
    }
  }
  return items;
}

/** How often an item is followed up: what the admin chose, else daily when it is pressing and weekly otherwise. */
export function cadenceOf(item: TrackedItem): Cadence {
  if (item.done) return "off";
  if (item.follow?.cadence) return item.follow.cadence;
  if (item.priority === "Critical" || item.tone === "overdue" || item.tone === "soon") return "daily";
  return "weekly";
}

export const intervalDays = (cadence: Cadence): number => (cadence === "daily" ? 1 : cadence === "weekly" ? 7 : 0);

/** The date an item is next to be followed up, or null if it is paused or finished. */
export function nextFollowup(item: TrackedItem, today: string): string | null {
  const cadence = cadenceOf(item);
  if (cadence === "off") return null;
  if (item.follow?.nextOn) return item.follow.nextOn;
  const last = item.follow?.lastAt?.slice(0, 10);
  // Never followed up: it is due now. Otherwise one cadence after the last time.
  return last ? addDays(last, intervalDays(cadence)) : today;
}

/** True when an item should be on today's list for its cadence. */
export function isDueForFollowup(item: TrackedItem, today: string): boolean {
  const next = nextFollowup(item, today);
  return next !== null && next <= today;
}

/** The date of the next follow-up once one has just been done today. */
export const nextAfterDone = (cadence: Cadence, today: string): string | null => (cadence === "off" ? null : addDays(today, intervalDays(cadence)));

const PRIORITY_RANK: Record<string, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };
const TONE_RANK: Record<DueTone, number> = { overdue: 0, soon: 1, later: 2, none: 3, done: 4 };

/** Most pressing first: overdue, then due soon, then by priority and due date. Finished items go last. */
export function byUrgency(a: TrackedItem, b: TrackedItem): number {
  return (
    TONE_RANK[a.tone] - TONE_RANK[b.tone] ||
    (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999) ||
    (PRIORITY_RANK[a.priority ?? ""] ?? 4) - (PRIORITY_RANK[b.priority ?? ""] ?? 4) ||
    a.serial - b.serial
  );
}

export interface FollowupLists {
  /** On today's list: due for a daily follow-up. */
  daily: TrackedItem[];
  /** Due for a weekly follow-up. */
  weekly: TrackedItem[];
  /** Followed up already, with nothing due yet. */
  upToDate: TrackedItem[];
  /** Open items with neither a due date nor a follow-up date set by the admin. */
  noTimeline: TrackedItem[];
  paused: TrackedItem[];
}

export function followupLists(items: TrackedItem[], today: string): FollowupLists {
  const lists: FollowupLists = { daily: [], weekly: [], upToDate: [], noTimeline: [], paused: [] };
  for (const item of items) {
    if (item.done) continue;
    const cadence = cadenceOf(item);
    if (cadence === "off") lists.paused.push(item);
    else if (isDueForFollowup(item, today)) (cadence === "daily" ? lists.daily : lists.weekly).push(item);
    else lists.upToDate.push(item);
    if (!item.due && !item.follow?.nextOn) lists.noTimeline.push(item);
  }
  for (const list of Object.values(lists)) list.sort(byUrgency);
  return lists;
}

/** Days since the PMU last saved a change to the item, or null when that isn't known. */
export function daysSinceUpdate(item: TrackedItem, today: string): number | null {
  return item.updatedAt ? Math.max(daysBetween(item.updatedAt.slice(0, 10), today), 0) : null;
}

/** Items the PMUs changed most recently, newest first. */
export function recentlyUpdated(items: TrackedItem[], limit: number): TrackedItem[] {
  return items
    .filter((item) => item.updatedAt)
    .sort((a, b) => Date.parse(b.updatedAt!) - Date.parse(a.updatedAt!))
    .slice(0, limit);
}

export interface SectionSummary {
  key: string;
  pmu: PmuId;
  sectionId: string;
  section: string;
  total: number;
  done: number;
  overdue: number;
  dueSoon: number;
  noTimeline: number;
}

/** One entry per section of every PMU's latest sheet, in sheet order. */
export function sectionsOf(items: TrackedItem[]): SectionSummary[] {
  const map = new Map<string, SectionSummary>();
  for (const pmu of PMU_IDS) {
    for (const item of items) {
      if (item.pmu !== pmu) continue;
      const key = `${pmu}:${item.sectionId}`;
      const s = map.get(key) ?? { key, pmu, sectionId: item.sectionId, section: item.section, total: 0, done: 0, overdue: 0, dueSoon: 0, noTimeline: 0 };
      s.total++;
      if (item.done) s.done++;
      else if (item.tone === "overdue") s.overdue++;
      else if (item.tone === "soon") s.dueSoon++;
      if (!item.done && item.tone === "none") s.noTimeline++;
      map.set(key, s);
    }
  }
  return [...map.values()];
}
