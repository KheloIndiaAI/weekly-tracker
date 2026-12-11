// What can be attached to one cell of a sheet: a PMU's private comment, and documents.
// Shared by the screens and the Worker, so both hold to the same limits and file types.
import { FILL_CELLS, LAYOUT_COLUMNS, type FillCell } from "./sheet";
import type { Layout } from "./users";

/** A PMU's own comment on a cell. Only that PMU's login ever receives it. */
export interface CellNote {
  rowId: string;
  cell: FillCell;
  body: string;
  updatedAt: string;
}

/** A file attached to a cell. Everyone who can open the sheet can open it; the PMU's login and the super admin change it. */
export interface CellDocument {
  id: string;
  rowId: string;
  cell: FillCell;
  name: string;
  size: number;
  uploadedAt: string;
}

export const CELL_NOTE_MAX = 2000;
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const DOCUMENTS_PER_CELL = 10;

export function isContentCell(value: unknown): value is FillCell {
  return typeof value === "string" && (FILL_CELLS as readonly string[]).includes(value);
}

/** The cells of a row that can carry something, for this layout, in sheet order. */
export function contentCells(layout: Layout): FillCell[] {
  return LAYOUT_COLUMNS[layout].map((c) => c.key).filter(isContentCell);
}

/** A cell's column in the sheet's own words, such as "Status (as on date)". */
export function cellLabel(layout: Layout, cell: FillCell): string {
  const column = LAYOUT_COLUMNS[layout].find((c) => c.key === cell);
  return (column?.header ?? cell).replace(/\s*\n\s*/g, " ");
}

export const cellKey = (rowId: string, cell: FillCell): string => `${rowId}:${cell}`;

/**
 * How a file opens: `browser` shows it itself, `viewer` is the app's own reading page,
 * `download` has no way to be shown on a web page.
 */
export type OpensIn = "browser" | "viewer" | "download";

/** The files that can be attached, by extension. The type is always taken from here, never from the upload. */
const FILE_TYPES: Record<string, { type: string; opens: OpensIn }> = {
  pdf: { type: "application/pdf", opens: "browser" },
  png: { type: "image/png", opens: "browser" },
  jpg: { type: "image/jpeg", opens: "browser" },
  jpeg: { type: "image/jpeg", opens: "browser" },
  gif: { type: "image/gif", opens: "browser" },
  webp: { type: "image/webp", opens: "browser" },
  bmp: { type: "image/bmp", opens: "browser" },
  txt: { type: "text/plain; charset=utf-8", opens: "browser" },
  docx: { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", opens: "viewer" },
  xlsx: { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", opens: "viewer" },
  csv: { type: "text/csv; charset=utf-8", opens: "viewer" },
  doc: { type: "application/msword", opens: "download" },
  xls: { type: "application/vnd.ms-excel", opens: "download" },
  ppt: { type: "application/vnd.ms-powerpoint", opens: "download" },
  pptx: { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation", opens: "download" },
  odt: { type: "application/vnd.oasis.opendocument.text", opens: "download" },
  ods: { type: "application/vnd.oasis.opendocument.spreadsheet", opens: "download" },
  tif: { type: "image/tiff", opens: "download" },
  tiff: { type: "image/tiff", opens: "download" },
  heic: { type: "image/heic", opens: "download" },
};

/** For a file picker's `accept`. */
export const DOCUMENT_ACCEPT = Object.keys(FILE_TYPES)
  .map((extension) => `.${extension}`)
  .join(",");

export const extensionOf = (name: string): string => /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "";

export const documentType = (name: string) => FILE_TYPES[extensionOf(name)] ?? null;

/** A file's name without any folder or control characters, short enough to store. */
export function cleanFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const bare = (name.split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f\u007f"]/g, "").trim();
  if (!bare.replace(/\./g, "")) return "file";
  if (bare.length <= 150) return bare;
  const extension = extensionOf(bare);
  return `${bare.slice(0, 140)}.${extension}`;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
