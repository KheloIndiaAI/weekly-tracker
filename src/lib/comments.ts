// The super admin's comments on rows, shown in the sheet's Comments column. The PMUs read them there.

export interface Comment {
  id: string;
  rowId: string;
  body: string;
  author: string;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
}

export const COMMENT_MAX = 4000;

export interface CommentIndex {
  /** Rows with any comment. */
  rows: Set<string>;
  /** Open comments per row. */
  openByRow: Map<string, number>;
}

export function indexComments(comments: Comment[]): CommentIndex {
  const rows = new Set<string>();
  const openByRow = new Map<string, number>();
  for (const comment of comments) {
    rows.add(comment.rowId);
    if (comment.resolvedAt) continue;
    openByRow.set(comment.rowId, (openByRow.get(comment.rowId) ?? 0) + 1);
  }
  return { rows, openByRow };
}
