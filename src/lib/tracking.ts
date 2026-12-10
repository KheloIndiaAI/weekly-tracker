// Tracking for the super admin: every item on the PMUs' latest sheets, with who last touched it, and when it
// is next to be followed up. Daily and weekly follow-up lists come from here.
import { addDays, daysBetween } from "./dates";
import { isDone, type Row, type Section, type Week } from "./sheet";
import { PMU_IDS, PMUS, type Layout, type PmuId } from "./users";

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
  responsibility: string;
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

/** A row in one line. Activity sheets name the activity in its component column; the tracker's rows are described by their task. */
export const rowTitle = (row: Pick<Row, "task" | "component">, layout: Layout): string =>
  clip(layout === "tracker" ? row.task : row.component || row.task, 140);

export function trackedItems(entries: Entry[], followups: Followup[]): TrackedItem[] {
  const follows = new Map(followups.map((f) => [`${f.pmu}:${f.rowId}`, f]));
  const items: TrackedItem[] = [];
  for (const { pmu, latest } of entries) {
    if (!latest) continue;
    const tracker = PMUS[pmu].layout === "tracker";
    let serial = 0;
    for (const section of latest.sections as Section[]) {
      for (const row of section.rows) {
        serial++;
        const key = `${pmu}:${row.id}`;
        items.push({
          key,
          pmu,
          weekOf: latest.weekOf,
          sectionId: section.id,
          section: section.component || "(no group)",
          rowId: row.id,
          serial,
          title: rowTitle(row, PMUS[pmu].layout),
          detail: clip(tracker ? row.component : row.task, 220),
          responsibility: row.responsibility,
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

/** How often an item is followed up: what the admin chose, else weekly. */
export function cadenceOf(item: TrackedItem): Cadence {
  if (item.done) return "off";
  return item.follow?.cadence ?? "weekly";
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

const PMU_RANK = Object.fromEntries(PMU_IDS.map((pmu, index) => [pmu, index])) as Record<PmuId, number>;

/** Open items first, then by the admin's next follow-up date (none set comes first), then in sheet order. */
export function byUrgency(a: TrackedItem, b: TrackedItem): number {
  return (
    Number(a.done) - Number(b.done) ||
    (a.follow?.nextOn ?? "").localeCompare(b.follow?.nextOn ?? "") ||
    PMU_RANK[a.pmu] - PMU_RANK[b.pmu] ||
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
  paused: TrackedItem[];
}

export function followupLists(items: TrackedItem[], today: string): FollowupLists {
  const lists: FollowupLists = { daily: [], weekly: [], upToDate: [], paused: [] };
  for (const item of items) {
    if (item.done) continue;
    const cadence = cadenceOf(item);
    if (cadence === "off") lists.paused.push(item);
    else if (isDueForFollowup(item, today)) (cadence === "daily" ? lists.daily : lists.weekly).push(item);
    else lists.upToDate.push(item);
  }
  for (const list of Object.values(lists)) list.sort(byUrgency);
  return lists;
}

/** Days since the PMU last saved a change to the item, or null when that isn't known. */
export function daysSinceUpdate(item: TrackedItem, today: string): number | null {
  return item.updatedAt ? Math.max(daysBetween(item.updatedAt.slice(0, 10), today), 0) : null;
}

export interface SectionSummary {
  key: string;
  pmu: PmuId;
  sectionId: string;
  section: string;
  total: number;
  done: number;
}

/** One entry per section of every PMU's latest sheet, in sheet order. */
export function sectionsOf(items: TrackedItem[]): SectionSummary[] {
  const map = new Map<string, SectionSummary>();
  for (const pmu of PMU_IDS) {
    for (const item of items) {
      if (item.pmu !== pmu) continue;
      const key = `${pmu}:${item.sectionId}`;
      const s = map.get(key) ?? { key, pmu, sectionId: item.sectionId, section: item.section, total: 0, done: 0 };
      s.total++;
      if (item.done) s.done++;
      map.set(key, s);
    }
  }
  return [...map.values()];
}
