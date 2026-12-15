import type { Layout, PmuId } from "./users";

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
export const FILL_CELLS = ["component", "task", "responsibility", "status", "nextSteps"] as const;
export type FillCell = (typeof FILL_CELLS)[number];

/** The lettering of one cell, as set from the toolbar. Anything left out follows the sheet's own look. */
export interface CellFormat {
  font?: SheetFont;
  /** In pixels at normal zoom. */
  size?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** A colour such as #c00000. */
  color?: string;
  align?: Alignment;
}

export type CellFormats = Partial<Record<FillCell, CellFormat>>;

export const SHEET_FONTS = ["Calibri", "Arial", "Times New Roman", "Cambria"] as const;
export type SheetFont = (typeof SHEET_FONTS)[number];

export const ALIGNMENTS = ["left", "center", "right"] as const;
export type Alignment = (typeof ALIGNMENTS)[number];

export const FONT_SIZES = [10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32] as const;
/** The sheet's own text size. */
export const BASE_SIZE = 13;
export const MIN_SIZE = 8;
export const MAX_SIZE = 48;

/** The next size up or down the list from the one a cell has now. */
export function stepSize(size: number, change: 1 | -1): number {
  const next = change > 0 ? FONT_SIZES.find((s) => s > size) : [...FONT_SIZES].reverse().find((s) => s < size);
  return next ?? size;
}

export interface Row {
  id: string;
  /** The row's own component label, used by the activity layout (SGM, NSDF). */
  component: string;
  task: string;
  /** "Responsibility (Officer / Team)". */
  responsibility: string;
  status: string;
  nextSteps: string;
  /** Colour for the whole row. */
  highlight: Highlight;
  /** Colours for single cells, drawn over the row colour. */
  fills: Partial<Record<FillCell, Highlight>>;
  /** Font, size, colour and so on for single cells. */
  formats?: CellFormats;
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
    responsibility: "",
    status: "",
    nextSteps: "",
    highlight: "none",
    fills: {},
    formats: {},
    text: "normal",
    ...patch,
  };
}

/** Keeps only the fields a row has today, so anything stored by an older version of the app is dropped on the next save. */
export function cleanRow(row: Row): Row {
  const fills = Object.fromEntries(
    Object.entries(row.fills ?? {}).filter(([key]) => (FILL_CELLS as readonly string[]).includes(key))
  ) as Row["fills"];
  return {
    id: row.id,
    component: row.component ?? "",
    task: row.task ?? "",
    responsibility: row.responsibility ?? "",
    status: row.status ?? "",
    nextSteps: row.nextSteps ?? "",
    highlight: row.highlight ?? "none",
    fills,
    text: row.text ?? "normal",
    formats: Object.fromEntries(Object.entries(row.formats ?? {}).filter(([key]) => (FILL_CELLS as readonly string[]).includes(key))),
    ...(row.updatedAt ? { updatedAt: row.updatedAt } : {}),
  };
}

export const cleanSections = (sections: Section[]): Section[] =>
  sections.map((section) => ({ ...section, rows: section.rows.map(cleanRow) }));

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

/** The edits that take `ops` back, given the sheet as it was before them. Used by Undo. */
export function invertOps(sections: Section[], ops: Op[]): Op[] {
  const inverse: Op[] = [];
  let now = sections;
  for (const op of ops) {
    const back = invertOp(now, op);
    if (back) inverse.unshift(back);
    now = applyOp(now, op);
  }
  return inverse;
}

function invertOp(sections: Section[], op: Op): Op | null {
  switch (op.type) {
    case "addRow":
      return { type: "deleteRow", rowId: op.row.id };
    case "updateRow": {
      const found = findRow(sections, op.rowId);
      if (!found) return null;
      // A cell that had no formatting goes back to an empty set, which is saved; "undefined" would not be.
      const patch = Object.fromEntries(Object.keys(op.patch).map((key) => [key, found.row[key as keyof RowFields] ?? (key === "formats" ? {} : "")]));
      return { type: "updateRow", rowId: op.rowId, patch: patch as Partial<RowFields> };
    }
    case "deleteRow": {
      const found = findRow(sections, op.rowId);
      return found && { type: "addRow", sectionId: found.section.id, index: found.index, row: found.row };
    }
    case "moveRow": {
      const found = findRow(sections, op.rowId);
      return found && { type: "moveRow", rowId: op.rowId, sectionId: found.section.id, index: found.index };
    }
    case "addSection":
      return { type: "deleteSection", sectionId: op.section.id };
    case "updateSection": {
      const section = sections.find((s) => s.id === op.sectionId);
      return section ? { type: "updateSection", sectionId: op.sectionId, component: section.component } : null;
    }
    case "deleteSection": {
      const index = sections.findIndex((s) => s.id === op.sectionId);
      return index === -1 ? null : { type: "addSection", index, section: sections[index] };
    }
    case "moveSection": {
      const index = sections.findIndex((s) => s.id === op.sectionId);
      return index === -1 ? null : { type: "moveSection", sectionId: op.sectionId, index };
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

export function isDone(row: Pick<Row, "highlight" | "status">): boolean {
  return row.highlight === "green" || /^\s*(done|completed?)\b/i.test(row.status);
}

/** Starts a new week from an earlier one, optionally leaving out finished rows. */
export function carryForward(sections: Section[], dropDone: boolean): Section[] {
  return cleanSections(sections)
    .map((section) => ({ ...section, rows: section.rows.filter((row) => !(dropDone && isDone(row))) }))
    .filter((section) => section.rows.length > 0 || !dropDone);
}

export interface WeekStats {
  total: number;
  done: number;
}

export function weekStats(week: Pick<Week, "sections">): WeekStats {
  const stats: WeekStats = { total: 0, done: 0 };
  for (const section of week.sections) {
    for (const row of section.rows) {
      stats.total++;
      if (isDone(row)) stats.done++;
    }
  }
  return stats;
}

// ---------- Group colours ----------

/** How many colours the groups take turns with: `.tone-1` onwards in styles.css. */
const TONES = 6;

/** Each group's colour by name, in sheet order, so it keeps its colour while the sheet is filtered or reordered on screen. */
export function groupTones(sections: Section[]): Map<string, string> {
  const tones = new Map<string, string>();
  for (const { component } of sections) {
    if (!tones.has(component)) tones.set(component, `tone-${(tones.size % TONES) + 1}`);
  }
  return tones;
}

// ---------- Layouts ----------

export type ColumnKey = "sno" | FillCell;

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
    { key: "component", header: "Component", width: 150, excel: 16 },
    { key: "task", header: "Immediate Action / Task", width: 300, excel: 34 },
    { key: "responsibility", header: "Responsibility\n(Officer / Team)", width: 168, excel: 16 },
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
/** A layout's columns that hold text: all but the row number. */
export const textCells = (layout: Layout): FillCell[] => LAYOUT_COLUMNS[layout].flatMap((c) => (c.key === "sno" ? [] : [c.key]));

export const SECTION_NAME: Record<Layout, string> = { tracker: "Group", activity: "Group" };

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
