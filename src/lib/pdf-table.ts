// Rebuilds a ruled table from what a PDF draws: characters, border lines and filled boxes.
// Positions are in points from the top left of each page.
import { dateInTitle, parseLooseDate } from "./dates";
import { clean, hueName, matchHeader, type Column, type SourceCell, type SourceRow } from "./import-rows";
import { fromRuns, type Run } from "./richtext";
import type { TextStyle } from "./sheet";
import type { Layout } from "./users";

export interface Glyph {
  ch: string;
  /** Left edge, width, baseline and font size. */
  x: number;
  w: number;
  y: number;
  size: number;
  bold: boolean;
  color: string;
  /** The point that decides which cell the character is in. */
  cx: number;
  cy: number;
}

/** A straight border: `at` is its y when it runs across, its x when it runs down. */
export interface Line {
  at: number;
  from: number;
  to: number;
}

export interface Fill {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  hex: string;
}

export interface PageContent {
  glyphs: Glyph[];
  across: Line[];
  down: Line[];
  fills: Fill[];
  /** Set for a page read from a picture, whose borders sit a little differently on every page. */
  scanned?: boolean;
}

interface Rule {
  at: number;
  spans: [number, number][];
}

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

interface HeaderColumn {
  key: Column;
  x0: number;
  x1: number;
}

/** Borders are often drawn in pieces, one per cell. This joins the pieces that lie on one line. */
function joinLines(lines: Line[]): Rule[] {
  const groups: Line[][] = [];
  for (const line of [...lines].sort((a, b) => a.at - b.at)) {
    const last = groups[groups.length - 1];
    if (last && line.at - last[last.length - 1].at <= 1.5) last.push(line);
    else groups.push([line]);
  }
  return groups.map((group) => {
    const spans: [number, number][] = [];
    for (const { from, to } of [...group].sort((a, b) => a.from - b.from)) {
      const last = spans[spans.length - 1];
      if (last && from <= last[1] + 2.5) last[1] = Math.max(last[1], to);
      else spans.push([from, to]);
    }
    return { at: group.reduce((sum, line) => sum + line.at, 0) / group.length, spans };
  });
}

/**
 * A page break in the middle of a row, and some printouts above the header, leave a table open: no line across
 * where it ends. Its upright borders still stop there, so this gives the lines that close it.
 */
function openEnds(across: Line[], down: Rule[]): Line[] {
  const ends = down.flatMap((rule) => rule.spans.flatMap((span) => span.map((y) => ({ x: rule.at, y })))).sort((a, b) => a.y - b.y);
  const groups: (typeof ends)[] = [];
  for (const end of ends) {
    const last = groups[groups.length - 1];
    if (last && end.y - last[last.length - 1].y <= 1.5) last.push(end);
    else groups.push([end]);
  }
  return groups.flatMap((group) => {
    const at = group.reduce((sum, end) => sum + end.y, 0) / group.length;
    const xs = group.map((end) => end.x);
    const [from, to] = [Math.min(...xs), Math.max(...xs)];
    // A table ends where two or more of its borders stop and none runs on past.
    const open =
      to - from > 40 &&
      !down.some((rule) => rule.spans.some(([top, bottom]) => top < at - 3 && bottom > at + 3)) &&
      !across.some((line) => Math.abs(line.at - at) <= 3 && line.from < to && line.to > from);
    return open ? [{ at, from, to }] : [];
  });
}

const covers = (rule: Rule, position: number) => rule.spans.some(([from, to]) => position >= from - 1 && position <= to + 1);

/** The positions of the borders that cross `position`, in order. */
const crossing = (rules: Rule[], position: number) => rules.filter((rule) => covers(rule, position)).map((rule) => rule.at);

const inside = (glyphs: Glyph[], box: Box) => glyphs.filter((g) => g.cx > box.x0 && g.cx < box.x1 && g.cy > box.y0 && g.cy < box.y1);

interface TextLine {
  y: number;
  size: number;
  glyphs: Glyph[];
}

function textLines(glyphs: Glyph[]): TextLine[] {
  const lines: TextLine[] = [];
  for (const glyph of [...glyphs].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const line = lines[lines.length - 1];
    // Half a line's height keeps superscripts, as in "7th", with their line.
    if (line && glyph.y - line.y <= Math.max(line.size, glyph.size) * 0.5) line.glyphs.push(glyph);
    else lines.push({ y: glyph.y, size: glyph.size, glyphs: [glyph] });
  }
  for (const line of lines) line.glyphs.sort((a, b) => a.x - b.x);
  return lines.filter((line) => line.glyphs.some((g) => g.ch.trim()));
}

function lineRuns(line: TextLine): Run[] {
  const runs: Run[] = [];
  let end: number | null = null;
  let spaced = true;
  for (const glyph of line.glyphs) {
    const blank = !glyph.ch.trim();
    const gap = end !== null && glyph.x - end > glyph.size * 0.2 && !spaced && !blank;
    if (gap) runs.push({ text: " ", bold: runs[runs.length - 1]?.bold ?? false });
    runs.push({ text: glyph.ch, bold: blank ? (runs[runs.length - 1]?.bold ?? false) : glyph.bold });
    end = glyph.x + glyph.w;
    spaced = blank;
  }
  return runs;
}

const plainText = (runs: Run[]) => runs.map((run) => run.text).join("");

function extent(glyphs: Glyph[]): number {
  const seen = glyphs.filter((g) => g.ch.trim());
  return seen.length ? Math.max(...seen.map((g) => g.x + g.w)) - Math.min(...seen.map((g) => g.x)) : 0;
}

function firstWord(glyphs: Glyph[]): Glyph[] {
  const start = glyphs.findIndex((g) => g.ch.trim());
  const rest = glyphs.slice(start);
  const end = rest.findIndex((g, i) => i > 0 && (!g.ch.trim() || g.x - (rest[i - 1].x + rest[i - 1].w) > g.size * 0.2));
  return end === -1 ? rest : rest.slice(0, end);
}

const LIST_ITEM = /^\s*([•▪◦●‣–-]\s|\(?\d{1,2}[.)]\s|\(?[a-z][.)]\s)/i;

/**
 * A PDF keeps only where each line sits, not why it ended. A line broke by itself when the next word
 * had no room left on it; otherwise the writer started a new line.
 */
function cellText(glyphs: Glyph[], width: number, isName = false): { text: string; allBold: boolean; color: string } {
  const lines = textLines(glyphs);
  const runs: Run[] = [];
  lines.forEach((line, i) => {
    const next = lineRuns(line);
    if (i > 0) {
      const previous = lines[i - 1];
      const needed = extent(previous.glyphs) + line.size * 0.28 + extent(firstWord(line.glyphs));
      const wrapped = isName || (!LIST_ITEM.test(plainText(next)) && needed > (width - 4) * 0.9);
      const hyphenated = /\p{L}-\s*$/u.test(plainText(runs));
      const gap = line.y - previous.y > line.size * 2 ? "\n\n" : "\n";
      // Smaller print under the text is a note of its own, however full the line above is.
      const smaller = line.size < previous.size * 0.9;
      runs.push({ text: wrapped && !smaller ? (hyphenated ? "" : " ") : gap, bold: runs[runs.length - 1]?.bold ?? false });
    }
    runs.push(...next);
  });
  const visible = glyphs.filter((g) => g.ch.trim());
  const allBold = visible.length > 0 && visible.every((g) => g.bold);
  const text = clean(fromRuns(allBold ? runs.map((run) => ({ ...run, bold: false })) : runs).replace(/ {2,}/g, " "));
  return { text, allBold, color: visible[0]?.color ?? "000000" };
}

function textStyle(cell: { allBold: boolean; color: string } | undefined): TextStyle {
  if (!cell?.allBold) return "normal";
  const hue = hueName(cell.color);
  return hue === "red" || hue === "blue" ? hue : "bold";
}

function fillAt(fills: Fill[], box: Box) {
  const x = (box.x0 + box.x1) / 2;
  const y = (box.y0 + box.y1) / 2;
  // The last box painted over the middle of the cell is the one seen.
  const fill = fills.findLast((f) => x > f.x0 && x < f.x1 && y > f.y0 && y < f.y1);
  return fill ? hueName(fill.hex) : "none";
}

function findHeader(page: PageContent, across: Rule[], down: Rule[]): { top: number; bottom: number; columns: HeaderColumn[] } | null {
  for (let i = 0; i + 1 < across.length; i++) {
    const [top, bottom] = [across[i].at, across[i + 1].at];
    if (bottom - top < 5) continue;
    const edges = crossing(down, (top + bottom) / 2);
    const boxes = edges.slice(1).map((x1, j) => ({ x0: edges[j], x1, y0: top, y1: bottom }));
    const found = matchHeader(boxes.map((box) => cellText(inside(page.glyphs, box), box.x1 - box.x0, true).text));
    if (!found) continue;
    const columns = [...found].map(([key, index]) => ({ key, x0: boxes[index].x0, x1: boxes[index].x1 })).sort((a, b) => a.x0 - b.x0);
    return { top, bottom, columns };
  }
  return null;
}

/** The sheet's date, from the title lines above the header or beside it. */
function findWeekDate(page: PageContent, header: { top: number; bottom: number; columns: HeaderColumn[] }): string | null {
  const left = header.columns[0].x0;
  const right = header.columns[header.columns.length - 1].x1;
  const around = page.glyphs.filter((g) => g.cy < header.top || (g.cy < header.bottom && (g.cx < left || g.cx > right)));
  const year = new Date().getFullYear();
  for (const line of textLines(around)) {
    const text = plainText(lineRuns(line)).trim();
    const date = parseLooseDate(text) ?? dateInTitle(text, year);
    if (date) return date;
  }
  return null;
}

// Headings this app used to print when priorities sat at the top of a sheet. They are not groups of the sheet.
const PINNED_TITLE = "Today's priorities";
const APP_BANDS = new Set([PINNED_TITLE, "Other tasks"]);

const EXPECTED: Record<Layout, [Column, string][]> = {
  tracker: [
    ["component", "Component"],
    ["responsibility", "Responsibility"],
    ["status", "Status"],
    ["next", "Next Steps"],
  ],
  activity: [
    ["component", "Component"],
    ["status", "Status"],
    ["next", "Next Step"],
  ],
};

export interface TableRead {
  rows: SourceRow[];
  weekOf: string | null;
  warnings: string[];
  /** True when this app's own priority headings were found, so a group may appear twice. */
  hadPriorities: boolean;
}

/** Which component cell a row sits beside, as drawn on its page. */
interface Placed {
  page: number;
  cell: string;
}

/**
 * A component cell that runs over a page break is drawn once on each page, with its name on only one of them.
 * This gives all of its rows that name, as one cell.
 */
function joinAcrossPages(rows: SourceRow[], placed: Map<SourceRow, Placed>) {
  const cells: { page: number; cell: string; name: string; rows: SourceRow[] }[] = [];
  for (const row of rows) {
    const at = placed.get(row);
    if (!at) continue;
    const name = row.cells.component?.text ?? "";
    const last = cells[cells.length - 1];
    if (last && last.cell === at.cell) {
      last.name ||= name;
      last.rows.push(row);
    } else cells.push({ page: at.page, cell: at.cell, name, rows: [row] });
  }

  let group = cells.slice(0, 1);
  const finish = () => {
    if (group.length < 2) return;
    const name = group.find((c) => c.name)?.name ?? "";
    for (const row of group.flatMap((c) => c.rows)) {
      if (row.cells.component) row.cells.component.text = name;
      row.componentMerge = group[0].cell;
    }
  };
  for (const next of cells.slice(1)) {
    const previous = group[group.length - 1];
    const name = group.find((c) => c.name)?.name ?? "";
    if (next.page !== previous.page && (!name || !next.name || name === next.name)) group.push(next);
    else {
      finish();
      group = [next];
    }
  }
  finish();
}

/** Moves each pinned row back under the group named below its task. */
function unpin(rows: SourceRow[], pinned: SourceRow[]) {
  for (const row of pinned) {
    const task = row.cells.task;
    const split = task?.text.lastIndexOf("\n") ?? -1;
    const name = task && split >= 0 ? task.text.slice(split + 1).trim() : "";
    if (task && name) task.text = task.text.slice(0, split).trim();
    const band = rows.findIndex((r) => r.band === (name || "General"));
    if (band >= 0) rows.splice(band + 1, 0, row);
    else rows.push({ band: name || "General", cells: {}, componentMerge: null, textStyle: "normal" }, row);
  }
}

/**
 * The columns as they lie on a page without a header of its own, or null when its borders are elsewhere. A
 * scanned page may have been laid down a little to one side.
 */
function columnsOn(columns: HeaderColumn[], down: Rule[], scanned: boolean): HeaderColumn[] | null {
  const lefts = columns.map((c) => c.x0);
  const matches = (shift: number, tolerance: number) => lefts.every((x) => down.some((rule) => Math.abs(rule.at - x - shift) < tolerance));
  if (matches(0, 3)) return columns;
  if (!scanned) return null;
  const shift = down
    .map((rule) => rule.at - lefts[0])
    .filter((by) => Math.abs(by) < 40 && matches(by, 6))
    .sort((a, b) => Math.abs(a) - Math.abs(b))[0];
  return shift === undefined ? null : columns.map((c) => ({ ...c, x0: c.x0 + shift, x1: c.x1 + shift }));
}

/** Reads the table across all pages, or returns null when no page has a header row. */
export function readTable(pages: PageContent[], layout: Layout): TableRead | null {
  const rows: SourceRow[] = [];
  const pinned: SourceRow[] = [];
  let pinning = false;
  const placed = new Map<SourceRow, Placed>();
  const skipped: number[] = [];
  let columns: HeaderColumn[] | null = null;
  let weekOf: string | null = null;
  let hadPriorities = false;

  pages.forEach((page, pageIndex) => {
    const down = joinLines(page.down);
    // Not for a picture: a screenshot cut through a row would turn the sliver into a row of its own.
    const across = joinLines(page.scanned ? page.across : [...page.across, ...openEnds(page.across, down)]);
    const header = findHeader(page, across, down);
    if (header) {
      if (!columns) weekOf = findWeekDate(page, header);
      columns = header.columns;
    }
    if (!columns) return;
    // A later page without its own header must have its borders where the last one did.
    const found: HeaderColumn[] | null = header ? columns : columnsOn(columns, down, Boolean(page.scanned));
    if (!found) {
      if (page.glyphs.some((g) => g.ch.trim())) skipped.push(pageIndex + 1);
      return;
    }

    const task = found.find((c) => c.key === "task")!;
    const edges = crossing(across, (task.x0 + task.x1) / 2).filter((y) => !header || y >= header.bottom - 1);
    let firstOnPage = true;

    for (let i = 0; i + 1 < edges.length; i++) {
      const [top, bottom] = [edges[i], edges[i + 1]];
      if (bottom - top < 4) continue;
      const middle = (top + bottom) / 2;
      const table = { x0: found[0].x0, x1: found[found.length - 1].x1, y0: top, y1: bottom };

      // A heading is one cell across the table: no border between the columns.
      const merged = found.slice(1).every((c) => !down.some((rule) => Math.abs(rule.at - c.x0) < 3 && covers(rule, middle)));
      const filled = found.filter((c) => inside(page.glyphs, { ...c, y0: top, y1: bottom }).some((g) => g.ch.trim()));
      const onlyFirst = filled.length === 1 && filled[0] === found[0];
      const first = onlyFirst ? cellText(inside(page.glyphs, { ...found[0], y0: top, y1: bottom }), found[0].x1 - found[0].x0, true).text : "";
      if (merged || (layout === "activity" && onlyFirst && !/^\d+$/.test(first))) {
        const band = cellText(inside(page.glyphs, table), table.x1 - table.x0, true).text;
        if (!band) continue;
        pinning = band === PINNED_TITLE;
        if (APP_BANDS.has(band)) hadPriorities = true;
        else rows.push({ band, cells: {}, componentMerge: null, textStyle: "normal" });
        continue;
      }

      const cells: SourceRow["cells"] = {};
      let componentMerge: string | null = null;
      let componentCell = "";
      let style: TextStyle = "normal";
      for (const column of found) {
        const borders = crossing(across, (column.x0 + column.x1) / 2);
        const box = {
          x0: column.x0,
          x1: column.x1,
          // A merged cell cut by a page break has no border at the cut: it reaches the table's edge on this page.
          y0: borders.findLast((y) => y < middle) ?? edges[0],
          y1: borders.find((y) => y > middle) ?? edges[edges.length - 1],
        };
        const spansRows = box.y0 < top - 1 || box.y1 > bottom + 1;
        if (column.key === "component") {
          componentCell = `${pageIndex}:${Math.round(box.y0)}`;
          if (spansRows) componentMerge = componentCell;
        }
        // Text in any other merged cell belongs to its first row only.
        const repeat = column.key !== "component" && box.y0 < top - 1;
        const read = cellText(repeat ? [] : inside(page.glyphs, box), box.x1 - box.x0, column.key === "component");
        if (column.key === "task") style = textStyle(read);
        cells[column.key] = { text: read.text, fill: fillAt(page.fills, box) };
      }

      // A row cut in two by a page break has no number or label on its second half.
      const previous = rows[rows.length - 1];
      const continued = pageIndex > 0 && firstOnPage && cells.sno && !cells.sno.text && !cells.component?.text;
      firstOnPage = false;
      if (continued && previous && previous.band === undefined) {
        for (const [key, cell] of Object.entries(cells) as [Column, SourceCell][]) {
          const target = previous.cells[key];
          if (target && cell.text) target.text = clean(`${target.text} ${cell.text}`);
        }
        continue;
      }
      // The tracker's pinned rows name their component in its own column, so they need no moving.
      const row: SourceRow = { cells, componentMerge, textStyle: style };
      if (componentCell) placed.set(row, { page: pageIndex, cell: componentCell });
      (pinning && layout === "activity" ? pinned : rows).push(row);
    }
  });

  const last = columns as HeaderColumn[] | null;
  if (!last) return null;
  // Only the tracker's component cells group rows; elsewhere each row has its own label.
  if (layout === "tracker") joinAcrossPages(rows, placed);
  unpin(rows, pinned);
  const warnings: string[] = [];
  // A tracker printed by this app names its components in headings instead of a column.
  const headed = rows.some((row) => row.band !== undefined);
  const missing = EXPECTED[layout]
    .filter(([key]) => !last.some((c) => c.key === key) && !(key === "component" && headed))
    .map(([, name]) => name);
  if (missing.length) {
    warnings.push(
      `No ${missing.join(" or ")} column was found. If the table is split across pages sideways, put all its columns on one page.`
    );
  }
  if (skipped.length) warnings.push(`Page ${skipped.join(", ")} has text outside the table that was not read.`);
  return { rows, weekOf, warnings, hadPriorities };
}
