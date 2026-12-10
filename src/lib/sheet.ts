import { addDays, daysBetween } from "./dates";
import type { Layout, PmuId } from "./users";

export const PRIORITIES = ["Critical", "High", "Medium", "Low"] as const;
export type Priority = (typeof PRIORITIES)[number];

/** Row fill colours, as used in the Excel sheet (green marks a finished task). */
export const HIGHLIGHTS = ["none", "green", "yellow", "orange", "red", "blue", "purple", "grey"] as const;
export type Highlight = (typeof HIGHLIGHTS)[number];

export const TEXT_STYLES = ["normal", "bold", "red", "blue"] as const;
export type TextStyle = (typeof TEXT_STYLES)[number];

export const HIGHLIGHT_LABEL: Record<Highlight, string> = {
  none: "No fill",
  green: "Green (done)",
  yellow: "Yellow",
  orange: "Orange",
  red: "Red",
  blue: "Blue",
  purple: "Purple",
  grey: "Grey",
};

export const TEXT_STYLE_LABEL: Record<TextStyle, string> = {
  normal: "Normal",
  bold: "Bold",
  red: "Red bold",
  blue: "Blue bold",
};

/** Cells that can carry their own fill colour, as single cells do in the PMUs' sheets. */
export const FILL_CELLS = ["component", "task", "owner", "responsibility", "days", "priority", "due", "status", "nextSteps"] as const;
export type FillCell = (typeof FILL_CELLS)[number];

export interface Row {
  id: string;
  /** The row's own component label, used by the activity layout (SGM, NSDF). */
  component: string;
  task: string;
  /** "Task Owner (Department)". */
  owner: string;
  /** "Responsibility (Officer / Team)". */
  responsibility: string;
  /** "Expected Completion (Days)", counted from the week's date. */
  days: number | null;
  priority: Priority | null;
  /** A fixed completion date. When null the date is worked out from `days`. */
  dueDate: string | null;
  status: string;
  nextSteps: string;
  /** Colour for the whole row. */
  highlight: Highlight;
  /** Colours for single cells, drawn over the row colour. */
  fills: Partial<Record<FillCell, Highlight>>;
  text: TextStyle;
  /** When the PMU last saved a change to this row. Set by the server, never by the browser. */
  updatedAt?: string;
}

/** A component: the merged cell in column B and the rows beside it. */
export interface Section {
  id: string;
  component: string;
  rows: Row[];
}

export interface Week {
  pmu: PmuId;
  /** The sheet's date (cell K1 in the Excel file). */
  weekOf: string;
  sections: Section[];
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
}

export type RowFields = Omit<Row, "id">;

export type Op =
  | { type: "addRow"; sectionId: string; index: number; row: Row }
  | { type: "updateRow"; rowId: string; patch: Partial<RowFields> }
  | { type: "deleteRow"; rowId: string }
  | { type: "moveRow"; rowId: string; sectionId: string; index: number }
  | { type: "addSection"; index: number; section: Section }
  | { type: "updateSection"; sectionId: string; component: string }
  | { type: "deleteSection"; sectionId: string }
  | { type: "moveSection"; sectionId: string; index: number };

export function newId(): string {
  return crypto.randomUUID();
}

export function blankRow(patch: Partial<RowFields> = {}): Row {
  return {
    id: newId(),
    component: "",
    task: "",
    owner: "",
    responsibility: "",
    days: null,
    priority: null,
    dueDate: null,
    status: "",
    nextSteps: "",
    highlight: "none",
    fills: {},
    text: "normal",
    ...patch,
  };
}

const clamp = (value: number, max: number) => Math.max(0, Math.min(Math.trunc(value), max));

function withoutRow(sections: Section[], rowId: string): { sections: Section[]; row: Row | null } {
  let found: Row | null = null;
  const next = sections.map((section) => {
    const index = section.rows.findIndex((row) => row.id === rowId);
    if (index === -1) return section;
    found = section.rows[index];
    return { ...section, rows: section.rows.filter((row) => row.id !== rowId) };
  });
  return { sections: next, row: found };
}

function insertRow(sections: Section[], sectionId: string, index: number, row: Row): Section[] {
  return sections.map((section) => {
    if (section.id !== sectionId) return section;
    const rows = [...section.rows];
    rows.splice(clamp(index, rows.length), 0, row);
    return { ...section, rows };
  });
}

/**
 * Applies one edit. The browser applies it at once and the server applies the same edit
 * to the stored sheet, so both end up alike. Edits naming something missing change nothing.
 */
export function applyOp(sections: Section[], op: Op): Section[] {
  switch (op.type) {
    case "addRow": {
      if (!sections.some((s) => s.id === op.sectionId) || findRow(sections, op.row.id)) return sections;
      return insertRow(sections, op.sectionId, op.index, op.row);
    }
    case "updateRow":
      return sections.map((section) =>
        section.rows.some((row) => row.id === op.rowId)
          ? { ...section, rows: section.rows.map((row) => (row.id === op.rowId ? { ...row, ...op.patch } : row)) }
          : section
      );
    case "deleteRow":
      return withoutRow(sections, op.rowId).sections;
    case "moveRow": {
      if (!sections.some((s) => s.id === op.sectionId)) return sections;
      const { sections: rest, row } = withoutRow(sections, op.rowId);
      return row ? insertRow(rest, op.sectionId, op.index, row) : sections;
    }
    case "addSection": {
      if (sections.some((s) => s.id === op.section.id)) return sections;
      const next = [...sections];
      next.splice(clamp(op.index, next.length), 0, op.section);
      return next;
    }
    case "updateSection":
      return sections.map((s) => (s.id === op.sectionId ? { ...s, component: op.component } : s));
    case "deleteSection":
      return sections.filter((s) => s.id !== op.sectionId);
    case "moveSection": {
      const section = sections.find((s) => s.id === op.sectionId);
      if (!section) return sections;
      const next = sections.filter((s) => s.id !== op.sectionId);
      next.splice(clamp(op.index, next.length), 0, section);
      return next;
    }
  }
}

export function findRow(sections: Section[], rowId: string): { section: Section; row: Row; index: number } | null {
  for (const section of sections) {
    const index = section.rows.findIndex((row) => row.id === rowId);
    if (index !== -1) return { section, row: section.rows[index], index };
  }
  return null;
}

/** The "Expected Date of Completion": the fixed date, or the week's date plus the days, less one (as in Excel). */
export function dueDateOf(row: Pick<Row, "dueDate" | "days">, weekOf: string): string | null {
  if (row.dueDate) return row.dueDate;
  if (row.days === null) return null;
  return addDays(weekOf, row.days - 1);
}

export function isDone(row: Pick<Row, "highlight" | "status">): boolean {
  return row.highlight === "green" || /^\s*(done|completed?)\b/i.test(row.status);
}

export type DueTone = "overdue" | "soon" | "later" | "done" | "none";

export function dueTone(row: Row, weekOf: string, today: string): DueTone {
  const due = dueDateOf(row, weekOf);
  if (!due) return "none";
  if (isDone(row)) return "done";
  const left = daysBetween(today, due);
  if (left < 0) return "overdue";
  return left <= 3 ? "soon" : "later";
}

/**
 * Starts a new week from an earlier one. Due dates stay where they were, so the day counts
 * become the days left from the new week's date.
 */
export function carryForward(sections: Section[], fromWeek: string, toWeek: string, dropDone: boolean): Section[] {
  return sections
    .map((section) => ({
      ...section,
      rows: section.rows
        .filter((row) => !(dropDone && isDone(row)))
        .map((row) => {
          if (row.dueDate || row.days === null) return { ...row };
          const due = dueDateOf(row, fromWeek)!;
          return { ...row, days: daysBetween(toWeek, due) + 1 };
        }),
    }))
    .filter((section) => section.rows.length > 0 || !dropDone);
}

export interface WeekStats {
  total: number;
  done: number;
  overdue: number;
  open: Record<Priority, number>;
}

export function weekStats(week: Pick<Week, "sections" | "weekOf">, today: string): WeekStats {
  const stats: WeekStats = { total: 0, done: 0, overdue: 0, open: { Critical: 0, High: 0, Medium: 0, Low: 0 } };
  for (const section of week.sections) {
    for (const row of section.rows) {
      stats.total++;
      if (isDone(row)) {
        stats.done++;
        continue;
      }
      if (row.priority) stats.open[row.priority]++;
      if (dueTone(row, week.weekOf, today) === "overdue") stats.overdue++;
    }
  }
  return stats;
}

export function normalizePriority(value: string): Priority | null {
  const text = value.trim().toLowerCase();
  return PRIORITIES.find((p) => p.toLowerCase() === text) ?? null;
}

// ---------- Layouts ----------

export type ColumnKey = "sno" | "section" | FillCell;

export interface ColumnDef {
  key: ColumnKey;
  header: string;
  /** Width on screen, in pixels. */
  width: number;
  /** Width in the Excel file, in characters. */
  excel: number;
  center?: boolean;
}

export const LAYOUT_COLUMNS: Record<Layout, ColumnDef[]> = {
  tracker: [
    { key: "sno", header: "S.No.", width: 52, excel: 5.1, center: true },
    { key: "section", header: "Component", width: 136, excel: 13, center: true },
    { key: "task", header: "Immediate Action / Task", width: 300, excel: 34 },
    { key: "owner", header: "Task Owner (Department)", width: 140, excel: 14 },
    { key: "responsibility", header: "Responsibility\n(Officer / Team)", width: 168, excel: 16 },
    { key: "days", header: "Expected Completion (Days)", width: 96, excel: 10.8, center: true },
    { key: "priority", header: "Priority", width: 92, excel: 9.5, center: true },
    { key: "due", header: "Expected Date of Completion", width: 118, excel: 13.4, center: true },
    { key: "status", header: "Status", width: 300, excel: 34 },
    { key: "nextSteps", header: "Next Steps", width: 240, excel: 26 },
  ],
  activity: [
    { key: "sno", header: "Sl. No.", width: 56, excel: 6.5, center: true },
    { key: "component", header: "Component", width: 170, excel: 16 },
    { key: "task", header: "Description", width: 320, excel: 32 },
    { key: "status", header: "Status (as on date)", width: 380, excel: 43 },
    { key: "nextSteps", header: "Next Step", width: 300, excel: 29 },
  ],
};

/** What the groups of rows are called in each layout. */
export const SECTION_NAME: Record<Layout, string> = { tracker: "Component", activity: "Group" };

export function hasColumn(layout: Layout, key: ColumnKey): boolean {
  return LAYOUT_COLUMNS[layout].some((column) => column.key === key);
}

/** Numbers every row in sheet order, as the S.No. column does. */
export function serials(sections: Section[]): Map<string, number> {
  const map = new Map<string, number>();
  let n = 1;
  for (const section of sections) for (const row of section.rows) map.set(row.id, n++);
  return map;
}
