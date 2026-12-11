// Reads a sheet from tables whose cells are already known, as in Word and CSV files.
import { dateInTitle, parseLooseDate } from "./dates";
import { decodeCsv, parseCsv } from "./csv";
import { paragraphText, readDocx, type Docx, type DocParagraph, type DocTable } from "./docx";
import { buildSections, clean, hueName, matchHeader, type Column, type ImportResult, type SourceRow } from "./import-rows";
import { fromRuns } from "./richtext";
import type { Highlight, TextStyle } from "./sheet";
import type { Layout } from "./users";

export interface GridCell {
  text: string;
  fill: Highlight;
  style: TextStyle;
  /** The first grid column the cell covers, and how many. */
  start: number;
  span: number;
  /** Names a cell merged downwards, the same in every row it covers. */
  merge: string | null;
  /** True in the rows below the one a merged cell starts in. */
  continued: boolean;
}

/** A line of text outside the tables, or a table. */
export type GridBlock = string | GridCell[][];

const NOT_FOUND = "Couldn't find the table. It needs a header row with columns such as Component, Task or Description, and Status.";

const dateOf = (text: string) => parseLooseDate(text.trim()) ?? dateInTitle(text, new Date().getFullYear());

/** Reads every table under a header row; the lines before and between them give the date and group headings. */
export function readGrid(blocks: GridBlock[], layout: Layout): ImportResult {
  const rows: SourceRow[] = [];
  let columns: [Column, number][] | null = null;
  let weekOf: string | null = null;
  /** The last line of text seen since the previous table. */
  let heading = "";
  const addBand = (band: string) => rows.push({ band, cells: {}, componentMerge: null, textStyle: "normal" });

  for (const block of blocks) {
    if (typeof block === "string") {
      if (!columns) weekOf ??= dateOf(block);
      else if (block.trim()) heading = clean(block);
      continue;
    }
    // A line just above a further table names the group it holds.
    if (columns && heading && !dateOf(heading)) addBand(heading);
    heading = "";

    for (const row of block) {
      const found = matchHeader(row.map((cell) => cell.text));
      if (found) {
        columns = [...found].map(([key, index]): [Column, number] => [key, row[index].start]).sort((a, b) => a[1] - b[1]);
        continue;
      }
      const filled = row.filter((cell) => cell.text && !cell.continued);
      if (!columns) {
        for (const cell of filled) weekOf ??= dateOf(cell.text);
        continue;
      }
      const at = (key: Column) => {
        const start = columns!.find(([k]) => k === key)?.[1];
        return start === undefined ? undefined : row.find((cell) => cell.start <= start && start < cell.start + cell.span);
      };
      const first = at(columns[0][0]);
      // A heading across the sheet: one cell over the task's column too, or text in the first column only.
      const spans = first !== undefined && columns[0][0] !== "task" && first === at("task");
      const onlyFirst = filled.length === 1 && filled[0] === first && !/^\d+$/.test(first.text);
      if (filled.length > 0 && (spans || (onlyFirst && layout === "activity"))) {
        addBand(filled[0].text);
        continue;
      }

      const used = new Set<GridCell>();
      const cells: SourceRow["cells"] = {};
      for (const [key] of columns) {
        const cell = at(key);
        // A cell over two columns, or running down several rows, gives its text once. A component names every row.
        const repeat = !cell || used.has(cell) || (cell.continued && key !== "component");
        cells[key] = { text: repeat ? "" : cell.text, fill: cell?.fill ?? "none" };
        if (cell) used.add(cell);
      }
      rows.push({ cells, componentMerge: at("component")?.merge ?? null, textStyle: at("task")?.style ?? "normal" });
    }
  }

  if (!columns) throw new Error(NOT_FOUND);
  return { ...buildSections(rows, layout), weekOf };
}

// ---------- Word ----------

/** A cell's text, with bold phrases as **bold**. A cell that is bold throughout is a style instead. */
function cellContent(paragraphs: DocParagraph[]): { text: string; style: TextStyle } {
  const visible = paragraphs.flatMap((p) => p.runs).filter((run) => run.text.trim());
  const allBold = visible.length > 0 && visible.every((run) => run.bold);
  const text = clean(paragraphs.map((p) => p.marker + fromRuns(p.runs.map((run) => ({ text: run.text, bold: !allBold && run.bold })))).join("\n"));
  const hue = allBold && visible[0].color ? hueName(visible[0].color) : null;
  return { text, style: !allBold ? "normal" : hue === "red" || hue === "blue" ? hue : "bold" };
}

function gridOf(table: DocTable, number: number): GridCell[][] {
  /** The merged cell open in each grid column. */
  const merged = new Map<number, GridCell>();
  return table.rows.map((row, r) =>
    row.map((cell): GridCell => {
      const above = cell.merge === "continue" ? merged.get(cell.start) : undefined;
      if (above) return { ...above, continued: true };
      const read: GridCell = {
        ...cellContent(cell.paragraphs),
        fill: cell.fill ? hueName(cell.fill) : "none",
        start: cell.start,
        span: cell.span,
        merge: cell.merge === "start" ? `${number}:${r}:${cell.start}` : null,
        continued: false,
      };
      if (cell.merge === "start") merged.set(cell.start, read);
      return read;
    })
  );
}

/** The sheet in a Word document's tables. */
export function readWordTables({ blocks }: Docx, layout: Layout): ImportResult {
  return readGrid(
    blocks.map((block, i) => (block.kind === "paragraph" ? paragraphText(block) : gridOf(block, i))),
    layout
  );
}

/** A Word document with its tables typed. One holding only pictures of pages is for the caller to read. */
export async function importDocx(file: ArrayBuffer, layout: Layout): Promise<ImportResult | { pictures: Docx["pictures"] }> {
  const docx = await readDocx(file);
  if (!docx.blocks.some((block) => block.kind === "table") && docx.pictures.length) return { pictures: docx.pictures };
  return readWordTables(docx, layout);
}

// ---------- CSV ----------

export function importCsv(file: ArrayBuffer, layout: Layout): ImportResult {
  const table = parseCsv(decodeCsv(file)).map((row) =>
    row.map((value, i): GridCell => ({ text: clean(value), fill: "none", style: "normal", start: i, span: 1, merge: null, continued: false }))
  );
  return readGrid([table], layout);
}
