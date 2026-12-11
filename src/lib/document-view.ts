// Turns a Word, Excel or CSV document into plain paragraphs and tables that the app can show on a page.
import { decodeCsv, parseCsv } from "./csv";
import type { DocParagraph, DocTable } from "./docx";
import { hueName } from "./import-rows";
import type { Highlight } from "./sheet";

export interface ViewRun {
  text: string;
  bold: boolean;
  tone: "red" | "blue" | null;
}

export interface ViewCell {
  paragraphs: ViewRun[][];
  fill: Highlight;
  colSpan: number;
  rowSpan: number;
}

export type ViewBlock =
  | { kind: "text"; runs: ViewRun[] }
  | { kind: "table"; heading?: string; rows: ViewCell[][] }
  | { kind: "picture"; bytes: Uint8Array };

/** More than this is better read after downloading. */
const MAX_ROWS = 3000;

const plain = (text: string, bold = false): ViewRun[] => [{ text, bold, tone: null }];

// ---------- Word ----------

function wordRuns({ runs, marker }: DocParagraph): ViewRun[] {
  const read = runs.map((run) => {
    const hue = run.color ? hueName(run.color) : "none";
    return { text: run.text, bold: run.bold, tone: hue === "red" || hue === "blue" ? hue : null } satisfies ViewRun;
  });
  return marker ? [...plain(marker), ...read] : read;
}

function wordTable({ rows }: DocTable): ViewCell[][] {
  /** The cell still running downwards in each grid column. */
  const merged = new Map<number, ViewCell>();
  return rows.map((row) =>
    row.flatMap((cell) => {
      const above = cell.merge === "continue" ? merged.get(cell.start) : undefined;
      if (above) {
        above.rowSpan++;
        return [];
      }
      const read: ViewCell = {
        paragraphs: cell.paragraphs.map(wordRuns),
        fill: cell.fill ? hueName(cell.fill) : "none",
        colSpan: cell.span,
        rowSpan: 1,
      };
      if (cell.merge === "start") merged.set(cell.start, read);
      else merged.delete(cell.start);
      return [read];
    })
  );
}

export async function viewWord(file: ArrayBuffer): Promise<ViewBlock[]> {
  const { readDocx } = await import("./docx");
  const { blocks, pictures } = await readDocx(file);
  return [
    ...blocks.map((block): ViewBlock => (block.kind === "paragraph" ? { kind: "text", runs: wordRuns(block) } : { kind: "table", rows: wordTable(block) })),
    ...pictures.map(({ bytes }): ViewBlock => ({ kind: "picture", bytes })),
  ];
}

// ---------- CSV ----------

export function viewCsv(file: ArrayBuffer): ViewBlock[] {
  const rows = parseCsv(decodeCsv(file))
    .slice(0, MAX_ROWS)
    .map((row, i) => row.map((value): ViewCell => ({ paragraphs: [plain(value, i === 0)], fill: "none", colSpan: 1, rowSpan: 1 })));
  return [{ kind: "table", rows }];
}
