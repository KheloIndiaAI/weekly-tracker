import type ExcelJS from "exceljs";
import { dateInTitle, dateToISO, formatDay, parseLooseDate, weekTitle } from "./dates";
import { fromRuns, toRuns } from "./richtext";
import {
  blankRow,
  dueDateOf,
  LAYOUT_COLUMNS,
  newId,
  normalizePriority,
  type ColumnKey,
  type FillCell,
  type Highlight,
  type Priority,
  type Row,
  type Section,
  type TextStyle,
  type Week,
} from "./sheet";
import { PMUS, type Layout } from "./users";

// The Excel library is large, so it loads only when someone imports or exports.
async function loadExcel() {
  return (await import("exceljs")).default;
}

type Column = "sno" | "component" | "task" | "owner" | "responsibility" | "days" | "priority" | "due" | "status" | "next";

// Checked in this order, so "Task Owner" is an owner, "Expected Completion (Days)" is days
// and "Status (as on date)" is a status, not a date.
const HEADER_TESTS: [Column, RegExp][] = [
  ["sno", /^\s*(s\.?\s*no|sr\.?\s*no|sl\.?\s*no|#)/i],
  ["component", /component/i],
  ["owner", /owner|department/i],
  ["responsibility", /responsib|officer/i],
  ["days", /days/i],
  ["priority", /priority/i],
  ["status", /status|progress/i],
  ["next", /next/i],
  ["due", /date|deadline|due/i],
  ["task", /task|action|activity|description/i],
];

const FILL_OF: Partial<Record<Column, FillCell>> = {
  component: "component",
  task: "task",
  owner: "owner",
  responsibility: "responsibility",
  days: "days",
  priority: "priority",
  due: "due",
  status: "status",
  next: "nextSteps",
};

export interface ImportResult {
  sections: Section[];
  weekOf: string | null;
  rowCount: number;
  sheetName: string;
}

// ---------- Colours ----------

const PRIORITY_FILL: Record<Priority, string> = { Critical: "F4CCCC", High: "FCE5CD", Medium: "FFF2CC", Low: "EFEFEF" };

export const HIGHLIGHT_FILL: Record<Exclude<Highlight, "none">, string> = {
  green: "E2EFDA",
  yellow: "FFF2CC",
  orange: "FCE4D6",
  red: "F4CCCC",
  blue: "DDEBF7",
  purple: "E9DDF5",
  grey: "EDEDED",
};

const TEXT_COLOR: Partial<Record<TextStyle, string>> = { red: "C00000", blue: "1F4E79" };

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

function tinted(hex: string, tint: number): string {
  return [0, 2, 4]
    .map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16);
      const v = tint >= 0 ? c + (255 - c) * tint : c * (1 + tint);
      return Math.round(v).toString(16).padStart(2, "0");
    })
    .join("");
}

function hueName(hex: string): Highlight {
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

/** Theme colours by the index a cell uses: Excel numbers them lt1, dk1, lt2, dk2, accent1–6. */
function themeColors(workbook: ExcelJS.Workbook): string[] {
  const xml = (workbook as unknown as { _themes?: Record<string, string> })._themes?.theme1 ?? "";
  const read = (tag: string) =>
    xml.match(new RegExp(`<a:${tag}>\\s*<a:(?:srgbClr val|sysClr[^>]*lastClr)="([0-9A-Fa-f]{6})"`))?.[1] ?? null;
  const fallback = ["FFFFFF", "000000", "E7E6E6", "44546A", "4472C4", "ED7D31", "A5A5A5", "FFC000", "5B9BD5", "70AD47"];
  return ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6"].map(
    (tag, i) => read(tag) ?? fallback[i]
  );
}

function colorOf(color: Partial<ExcelJS.Color> | undefined, theme: string[]): string | null {
  if (!color) return null;
  const tint = (color as { tint?: number }).tint ?? 0;
  if (color.argb) return tinted(color.argb.slice(-6), tint);
  if (typeof color.theme === "number" && theme[color.theme]) return tinted(theme[color.theme], tint);
  return null;
}

function fillOf(cell: ExcelJS.Cell, theme: string[]): Highlight {
  const fill = cell.fill;
  if (!fill || fill.type !== "pattern" || fill.pattern !== "solid") return "none";
  const hex = colorOf(fill.fgColor, theme);
  return hex ? hueName(hex) : "none";
}

// ---------- Import ----------

// A formula that failed in Excel (such as #VALUE!) comes back as an invalid date.
const validDate = (date: Date) => (Number.isNaN(date.getTime()) ? null : dateToISO(date));

/** The cell's text. Bold phrases inside an otherwise plain cell come back as **bold**. */
function cellText(value: ExcelJS.CellValue, cellBold = false): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return validDate(value) ?? "";
  if ("richText" in value) {
    return fromRuns(value.richText.map((part) => ({ text: part.text, bold: !cellBold && Boolean(part.font?.bold) })));
  }
  if ("formula" in value || "sharedFormula" in value) {
    const result = (value as { result?: ExcelJS.CellValue }).result;
    return result === undefined ? "" : cellText(result);
  }
  if ("text" in value) return String(value.text);
  return "";
}

const isFormula = (value: ExcelJS.CellValue) =>
  typeof value === "object" && value !== null && ("formula" in value || "sharedFormula" in value);

function dateIn(value: ExcelJS.CellValue): string | null {
  if (value instanceof Date) return validDate(value);
  if (isFormula(value)) {
    const result = (value as { result?: ExcelJS.CellValue }).result;
    return result instanceof Date ? validDate(result) : null;
  }
  return typeof value === "string" ? parseLooseDate(value) : null;
}

function numberIn(value: ExcelJS.CellValue): number | null {
  const text = cellText(value).trim();
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  return Math.round(Number(text));
}

const clean = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

function findHeader(sheet: ExcelJS.Worksheet): { rowNumber: number; columns: Map<Column, number> } | null {
  for (let r = 1; r <= Math.min(sheet.rowCount, 15); r++) {
    const columns = new Map<Column, number>();
    sheet.getRow(r).eachCell((cell, col) => {
      const text = cellText(cell.value);
      const match = HEADER_TESTS.find(([key, test]) => !columns.has(key) && test.test(text));
      if (match) columns.set(match[0], col);
    });
    if (columns.has("task") && (columns.has("component") || columns.has("status"))) return { rowNumber: r, columns };
  }
  return null;
}

function findWeekDate(sheet: ExcelJS.Worksheet, headerRow: number, used: Set<number>): string | null {
  const year = new Date().getFullYear();
  for (let r = 1; r <= headerRow; r++) {
    let found: string | null = null;
    sheet.getRow(r).eachCell((cell, col) => {
      if (found || (r === headerRow && used.has(col))) return;
      found = dateIn(cell.value) ?? (r < headerRow ? dateInTitle(cellText(cell.value), year) : null);
    });
    if (found) return found;
  }
  return null;
}

/**
 * Reads a PMU sheet. The layout decides what the Component column means: the merged cells that group
 * rows (Khelo India), or each row's own label under full-width group bands (SGM, NSDF).
 */
export async function importWorkbook(file: ArrayBuffer, layout: Layout): Promise<ImportResult> {
  const Excel = await loadExcel();
  const workbook = new Excel.Workbook();
  await workbook.xlsx.load(file);
  const theme = themeColors(workbook);

  let sheet: ExcelJS.Worksheet | undefined;
  let header: ReturnType<typeof findHeader> = null;
  for (const candidate of workbook.worksheets) {
    header = findHeader(candidate);
    if (header) {
      sheet = candidate;
      break;
    }
  }
  if (!sheet || !header) {
    throw new Error("Couldn't find the header row. The sheet needs columns such as Component, Task or Description, and Status.");
  }

  const { columns, rowNumber } = header;
  const weekOf = findWeekDate(sheet, rowNumber, new Set(columns.values()));
  const mapped = [...columns.entries()].sort((a, b) => a[1] - b[1]);
  const at = (row: ExcelJS.Row, key: Column) => {
    const col = columns.get(key);
    return col ? row.getCell(col) : null;
  };
  const textAt = (row: ExcelJS.Row, key: Column) => {
    const cell = at(row, key);
    if (!cell || (cell.isMerged && cell.master.address !== cell.address && key !== "component")) return "";
    return clean(cellText(cell.value, Boolean(cell.font?.bold)));
  };

  const sections: Section[] = [];
  let current: Section | null = null;
  let mergedKey = "";
  let rowCount = 0;
  const startSection = (component: string) => {
    current = { id: newId(), component, rows: [] };
    sections.push(current);
    return current;
  };

  for (let r = rowNumber + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);

    // A group band: one cell merged across the row, or text in the first column only.
    const first = row.getCell(mapped[0][1]);
    const taskCell = at(row, "task");
    const spans = first.isMerged && taskCell?.isMerged && taskCell.master.address === first.master.address;
    const texts = mapped.map(([, col]) => clean(cellText(row.getCell(col).value))).filter(Boolean);
    const onlyFirst = texts.length === 1 && clean(cellText(first.value)) === texts[0] && !/^\d+$/.test(texts[0]);
    if ((spans || (onlyFirst && layout === "activity")) && texts.length > 0) {
      startSection(clean(cellText(first.master.value)));
      mergedKey = "";
      continue;
    }

    const componentCell = at(row, "component");
    const component = componentCell ? clean(cellText(componentCell.value)) : "";
    const fields = {
      task: textAt(row, "task"),
      owner: textAt(row, "owner"),
      responsibility: textAt(row, "responsibility"),
      status: textAt(row, "status"),
      nextSteps: textAt(row, "next"),
    };
    if (!Object.values(fields).some((value) => value && value !== "-")) continue;

    if (layout === "tracker") {
      const key = componentCell?.isMerged ? componentCell.master.address : component ? `${component}@${r}` : "";
      const continues = (current as Section | null)?.component === component && !componentCell?.isMerged;
      if (!current || (key && key !== mergedKey && !continues)) startSection(component || "General");
      if (key) mergedKey = key;
    } else if (!current) {
      startSection("General");
    }

    const days = at(row, "days") ? numberIn(at(row, "days")!.value) : null;
    const dueCell = at(row, "due");
    let dueDate: string | null = null;
    // A formula date is the sheet's own "week date + days" sum, which the app works out itself.
    if (dueCell && !isFormula(dueCell.value)) {
      dueDate = dateIn(dueCell.value);
      // A written date that matches the day count adds nothing, so the date keeps following the days.
      if (dueDate && weekOf && days !== null && dueDateOf({ days, dueDate: null }, weekOf) === dueDate) dueDate = null;
    }

    const cellFills: [FillCell, Highlight][] = [];
    for (const [key] of mapped) {
      const fillKey = FILL_OF[key];
      if (!fillKey || (key === "component" && layout === "tracker")) continue;
      cellFills.push([fillKey, fillOf(at(row, key)!, theme)]);
    }
    const counts = new Map<Highlight, number>();
    for (const [, fill] of cellFills) counts.set(fill, (counts.get(fill) ?? 0) + 1);
    const [highlight] = [...counts.entries()]
      .filter(([fill, count]) => fill !== "none" && count * 2 > cellFills.length)
      .sort((a, b) => b[1] - a[1])[0] ?? ["none" as Highlight];
    const fills = Object.fromEntries(cellFills.filter(([, fill]) => fill !== "none" && fill !== highlight));

    const font = at(row, "task")?.font;
    const fontHex = colorOf(font?.color, theme);
    const fontHue = fontHex ? hueName(fontHex) : "none";
    const text: TextStyle = font?.bold ? (fontHue === "red" ? "red" : fontHue === "blue" ? "blue" : "bold") : "normal";

    const keep = (value: string) => (value === "-" ? "" : value);
    (current as Section | null)!.rows.push(
      blankRow({
        component: layout === "activity" ? keep(component) : "",
        task: keep(fields.task),
        owner: keep(fields.owner),
        responsibility: keep(fields.responsibility),
        status: keep(fields.status),
        nextSteps: keep(fields.nextSteps),
        days,
        priority: normalizePriority(textAt(row, "priority")),
        dueDate,
        highlight,
        fills,
        text,
      })
    );
    rowCount++;
  }

  return { sections: sections.filter((s) => s.rows.length > 0), weekOf, rowCount, sheetName: sheet.name };
}

// ---------- Export ----------

const thin = { style: "thin" as const, color: { argb: "FF7F7F7F" } };
const border = { top: thin, left: thin, bottom: thin, right: thin };
const solid = (hex: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb: `FF${hex}` } });
const excelDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

function rich(text: string, font: Partial<ExcelJS.Font>): ExcelJS.CellValue {
  const runs = toRuns(text);
  if (!runs.some((run) => run.bold)) return text;
  return { richText: runs.map((run) => ({ text: run.text, font: { ...font, ...(run.bold ? { bold: true } : {}) } })) };
}

function estimateHeight(values: string[], widths: number[], size: number): number {
  let lines = 1;
  values.forEach((value, i) => {
    const perLine = Math.max(6, Math.floor(widths[i] * (10 / size) * 1.15));
    const count = value.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / perLine)), 0);
    lines = Math.max(lines, count);
  });
  return Math.max(28, Math.min(409, lines * (size + 3.5) + 8));
}

export function exportFileName(week: Pick<Week, "pmu" | "weekOf">): string {
  return `Weekly Tracker - ${PMUS[week.pmu].name} - ${formatDay(week.weekOf)}.xlsx`;
}

function cellValue(key: ColumnKey, row: Row, section: Section, serial: number, r: number, weekOf: string, font: Partial<ExcelJS.Font>) {
  switch (key) {
    case "sno":
      return serial;
    case "section":
      return section.component;
    case "days":
      return row.days;
    case "priority":
      return row.priority;
    case "due": {
      const due = dueDateOf(row, weekOf);
      if (!row.dueDate && row.days !== null) return { formula: `$K$1+F${r}-1`, result: excelDate(due!) };
      return due ? excelDate(due) : null;
    }
    default:
      return rich(row[key], font);
  }
}

export async function exportWorkbook(week: Week): Promise<Blob> {
  const Excel = await loadExcel();
  const pmu = PMUS[week.pmu];
  const layout = pmu.layout;
  const columns = LAYOUT_COLUMNS[layout];
  const size = layout === "tracker" ? 9 : 10;
  const workbook = new Excel.Workbook();
  workbook.creator = "Weekly Tracker";
  const sheet = workbook.addWorksheet(`${pmu.name} ${week.weekOf}`.slice(0, 31), {
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
  });
  sheet.columns = [...columns.map(({ excel }) => ({ width: excel })), ...(layout === "tracker" ? [{ width: 13 }] : [])];
  const last = columns.length;

  let r = 1;
  if (layout === "activity") {
    sheet.mergeCells(1, 1, 1, last);
    const title = sheet.getCell(1, 1);
    title.value = pmu.name;
    title.fill = solid("4A5E70");
    title.font = { name: "Arial", size: 18, bold: true, color: { argb: "FFFFFFFF" } };
    title.alignment = { horizontal: "center", vertical: "middle" };
    sheet.getRow(1).height = 28;
    sheet.mergeCells(2, 1, 2, last);
    const subtitle = sheet.getCell(2, 1);
    subtitle.value = `Priority Activity List (${weekTitle(week.weekOf)})`;
    subtitle.fill = solid("AEAEAE");
    subtitle.font = { name: "Arial", size: 11, bold: true };
    subtitle.alignment = { horizontal: "center", vertical: "middle" };
    subtitle.border = border;
    sheet.getRow(2).height = 25;
    r = 3;
  }

  const head = sheet.getRow(r);
  head.height = layout === "tracker" ? 34.5 : 30;
  columns.forEach(({ header }, i) => {
    const cell = head.getCell(i + 1);
    cell.value = header;
    cell.fill = solid(layout === "tracker" ? "595959" : "747474");
    cell.font = { name: "Arial", size, bold: true, color: { argb: "FFFFFFFF" } };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = border;
  });
  if (layout === "tracker") {
    const weekCell = head.getCell(11);
    weekCell.value = excelDate(week.weekOf);
    weekCell.numFmt = "dd-mmm-yyyy";
    weekCell.font = { name: "Arial", size: 9, bold: true };
    weekCell.alignment = { horizontal: "left", vertical: "middle" };
  }
  sheet.views = [{ state: "frozen", ySplit: r }];
  r++;
  const firstData = r;

  let serial = 1;
  for (const section of week.sections) {
    if (section.rows.length === 0) continue;
    if (layout === "activity") {
      sheet.mergeCells(r, 1, r, last);
      const band = sheet.getCell(r, 1);
      band.value = section.component;
      band.fill = solid("D0D0D0");
      band.font = { name: "Arial", size: 11, bold: true };
      band.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      band.border = border;
      sheet.getRow(r).height = 22;
      r++;
    }
    const first = r;
    for (const row of section.rows) {
      writeRow(sheet.getRow(r), r, serial++, section, row, week.weekOf, layout, size);
      r++;
    }
    if (layout === "tracker" && r - 1 > first) sheet.mergeCells(first, 2, r - 1, 2);
  }

  const priorityCol = columns.findIndex((c) => c.key === "priority");
  if (priorityCol >= 0 && r > firstData) {
    const letter = String.fromCharCode(65 + priorityCol);
    // Present at runtime, missing from the library's types.
    const validations = (sheet as unknown as { dataValidations: { add(range: string, rule: ExcelJS.DataValidation): void } }).dataValidations;
    validations.add(`${letter}${firstData}:${letter}${r - 1}`, {
      type: "list",
      allowBlank: true,
      formulae: ['"Critical,High,Medium,Low"'],
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

function writeRow(target: ExcelJS.Row, r: number, serial: number, section: Section, row: Row, weekOf: string, layout: Layout, size: number) {
  const columns = LAYOUT_COLUMNS[layout];
  const color = TEXT_COLOR[row.text];
  const textCells = new Set<ColumnKey>(["task"]);
  target.height = estimateHeight(
    columns.map(({ key }) => (key === "sno" || key === "section" || key === "due" || key === "days" ? "" : String(row[key as keyof Row] ?? ""))),
    columns.map((c) => c.excel),
    size
  );

  columns.forEach(({ key, center }, i) => {
    const cell = target.getCell(i + 1);
    const styled = textCells.has(key) && row.text !== "normal";
    const font: Partial<ExcelJS.Font> = {
      name: "Arial",
      size,
      bold: key === "section" || styled,
      ...(styled && color ? { color: { argb: `FF${color}` } } : {}),
    };
    cell.value = cellValue(key, row, section, serial, r, weekOf, font);
    cell.font = font;
    cell.border = border;
    cell.alignment = { horizontal: center ? "center" : "left", vertical: layout === "tracker" ? "middle" : "top", wrapText: true };
    if (key === "due") cell.numFmt = "dd-mmm-yyyy";
    if (key === "sno" || key === "section") return;
    const fill = row.fills[key as FillCell] ?? (row.highlight !== "none" ? row.highlight : null);
    if (fill && fill !== "none") cell.fill = solid(HIGHLIGHT_FILL[fill]);
    else if (key === "priority" && row.priority) cell.fill = solid(PRIORITY_FILL[row.priority]);
  });
}
