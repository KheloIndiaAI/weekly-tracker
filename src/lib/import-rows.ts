// What Excel and PDF uploads share: which headers mean which column, what a colour means,
// and how the rows read from a sheet become sections.
import { blankRow, newId, type FillCell, type Highlight, type Section, type TextStyle } from "./sheet";
import type { Layout } from "./users";

export type Column = "sno" | "component" | "task" | "responsibility" | "status" | "next";

// Checked in this order, and each kind is taken from its first matching header only, left to right.
// A header that matches none of these is left out of the import.
const HEADER_TESTS: [Column, RegExp][] = [
  ["sno", /^\s*(s\.?\s*no|sr\.?\s*no|sl\.?\s*no|#)/i],
  ["component", /component/i],
  ["responsibility", /responsib|officer/i],
  ["status", /status|progress/i],
  ["next", /next/i],
  ["task", /task|action|activity|description/i],
];

const FILL_OF: Partial<Record<Column, FillCell>> = {
  component: "component",
  task: "task",
  responsibility: "responsibility",
  status: "status",
  next: "nextSteps",
};

export interface ImportResult {
  sections: Section[];
  weekOf: string | null;
  rowCount: number;
  /** Anything the person should check before importing. */
  warnings?: string[];
}

export interface SourceCell {
  text: string;
  fill: Highlight;
}

/** One row below the header, however the file stores it. */
export interface SourceRow {
  /** Set when the row is a heading across the sheet, naming the group below it. */
  band?: string;
  /** One entry for every column found in the header. */
  cells: Partial<Record<Column, SourceCell>>;
  /** Identifies a component cell merged over several rows; null when it covers this row only. */
  componentMerge: string | null;
  textStyle: TextStyle;
}

/** The columns named by a row of header cells, as positions in `texts`, or null when it isn't a header. */
export function matchHeader(texts: string[]): Map<Column, number> | null {
  const columns = new Map<Column, number>();
  texts.forEach((text, index) => {
    const match = HEADER_TESTS.find(([key, test]) => !columns.has(key) && test.test(text));
    if (match) columns.set(match[0], index);
  });
  return columns.has("task") && (columns.has("component") || columns.has("status")) ? columns : null;
}

export const clean = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

function hsl(hex: string): { h: number; s: number; l: number } {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}

/** The nearest of the app's colours to a six-digit hex colour. */
export function hueName(hex: string): Highlight {
  const { h, s, l } = hsl(hex);
  if (l > 0.965) return "none";
  if (s < 0.15) return "grey";
  if (h < 12 || h >= 340) return "red";
  if (h < 42) return "orange";
  if (h < 70) return "yellow";
  if (h < 170) return "green";
  if (h < 260) return "blue";
  return "purple";
}

/**
 * Groups rows into sections. A sheet is grouped by the headings across it, and Component labels each row.
 * A Khelo India sheet with no headings (its older form) is grouped by its merged Component cells instead.
 */
export function buildSections(rows: SourceRow[], layout: Layout): { sections: Section[]; rowCount: number } {
  const sections: Section[] = [];
  let current: Section | null = null;
  let mergedKey = "";
  let rowCount = 0;
  const startSection = (component: string) => {
    const section: Section = { id: newId(), component, rows: [] };
    sections.push(section);
    current = section;
    return section;
  };
  const keep = (value: string) => (value === "-" ? "" : value);
  const byComponent = layout === "tracker" && !rows.some((row) => row.band !== undefined);

  rows.forEach((source, index) => {
    if (source.band !== undefined) {
      startSection(source.band);
      mergedKey = "";
      return;
    }

    const textOf = (key: Column) => source.cells[key]?.text ?? "";
    const component = textOf("component");
    const fields = {
      task: textOf("task"),
      responsibility: textOf("responsibility"),
      status: textOf("status"),
      nextSteps: textOf("next"),
    };
    if (!Object.values(fields).some((value) => value && value !== "-")) return;

    let section = current as Section | null;
    if (byComponent) {
      const key = source.componentMerge ?? (component ? `${component}@${index}` : "");
      const continues = section?.component === component && !source.componentMerge;
      if (!section || (key && key !== mergedKey && !continues)) section = startSection(component || "General");
      if (key) mergedKey = key;
    }
    section ??= startSection("General");

    const cellFills: [FillCell, Highlight][] = [];
    for (const [key, cell] of Object.entries(source.cells) as [Column, SourceCell][]) {
      const fillKey = FILL_OF[key];
      if (!fillKey || (key === "component" && byComponent)) continue;
      cellFills.push([fillKey, cell.fill]);
    }
    const counts = new Map<Highlight, number>();
    for (const [, fill] of cellFills) counts.set(fill, (counts.get(fill) ?? 0) + 1);
    // A colour on most of the row is the row's colour; the rest stay on their own cells.
    const [highlight] = [...counts.entries()]
      .filter(([fill, count]) => fill !== "none" && count * 2 > cellFills.length)
      .sort((a, b) => b[1] - a[1])[0] ?? ["none" as Highlight];
    const fills = Object.fromEntries(cellFills.filter(([, fill]) => fill !== "none" && fill !== highlight));

    section.rows.push(
      blankRow({
        component: byComponent ? "" : keep(component),
        task: keep(fields.task),
        responsibility: keep(fields.responsibility),
        status: keep(fields.status),
        nextSteps: keep(fields.nextSteps),
        highlight,
        fills,
        text: source.textStyle,
      })
    );
    rowCount++;
  });

  return { sections: sections.filter((s) => s.rows.length > 0), rowCount };
}
