import { FILL_CELLS, LAYOUT_COLUMNS, type FillCell } from "./sheet";
import type { Layout, UserId } from "./users";

/** A note on a whole row (cell = null) or on one cell of it. */
export interface Comment {
  id: string;
  rowId: string;
  cell: FillCell | null;
  body: string;
  authorId: UserId;
  author: string;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
}

export const COMMENT_MAX = 2000;

export function isCommentCell(value: unknown): value is FillCell {
  return typeof value === "string" && (FILL_CELLS as readonly string[]).includes(value);
}

/** What a comment is on, in the sheet's own words: "Status (as on date)", or "Whole row". */
export function targetLabel(layout: Layout, cell: FillCell | null): string {
  if (!cell) return "Whole row";
  const column = LAYOUT_COLUMNS[layout].find((c) => c.key === cell);
  return (column?.header ?? cell).replace(/\s*\n\s*/g, " ");
}

/** The cells a comment can sit on, for this layout, in sheet order. */
export function commentCells(layout: Layout): FillCell[] {
  return LAYOUT_COLUMNS[layout].map((c) => c.key).filter(isCommentCell);
}

export const cellKey = (rowId: string, cell: FillCell | null) => `${rowId}:${cell ?? "row"}`;

export interface CommentIndex {
  /** Open comments per row (on the row or any of its cells). */
  openByRow: Map<string, number>;
  /** Keys (cellKey) of cells with at least one open comment. */
  openCells: Set<string>;
}

export function indexComments(comments: Comment[]): CommentIndex {
  const openByRow = new Map<string, number>();
  const openCells = new Set<string>();
  for (const comment of comments) {
    if (comment.resolvedAt) continue;
    openByRow.set(comment.rowId, (openByRow.get(comment.rowId) ?? 0) + 1);
    if (comment.cell) openCells.add(cellKey(comment.rowId, comment.cell));
  }
  return { openByRow, openCells };
}
