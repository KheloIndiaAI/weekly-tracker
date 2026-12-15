// Working on several rows at once, and the one text size of a sheet. Everything here returns edits (`Op`s), so it
// saves and undoes like any other change.
import { applyOp, BASE_SIZE, findRow, newId, type CellFormat, type CellFormats, type FillCell, type Op, type Row, type Section } from "./sheet";

/** The rows among `ids` that are on the sheet, from the top down. */
export const rowsInOrder = (sections: Section[], ids: ReadonlySet<string>): Row[] => sections.flatMap((s) => s.rows).filter((row) => ids.has(row.id));

/** Where rows are dropped: before or after a row of a group, or at the top of the group when no row is named. */
export interface DropPlace {
  sectionId: string;
  rowId?: string;
  after?: boolean;
}

/** Brings the rows together, in their present order, at `place`. Nothing changes if they are already there. */
export function moveRowsOps(sections: Section[], ids: ReadonlySet<string>, place: DropPlace): Op[] {
  const target = sections.find((s) => s.id === place.sectionId);
  const moving = rowsInOrder(sections, ids);
  if (!target || moving.length === 0) return [];

  // The first row that stays put and ends up below the moved ones.
  const staying = target.rows.filter((row) => !ids.has(row.id));
  let insertAt = 0;
  if (place.rowId) {
    const at = target.rows.findIndex((row) => row.id === place.rowId);
    if (at === -1) return [];
    insertAt = target.rows.slice(0, at).filter((row) => !ids.has(row.id)).length + (place.after && !ids.has(place.rowId) ? 1 : 0);
  }
  const next = staying[insertAt];

  const ops: Op[] = [];
  let now = sections;
  let previous: string | null = null;
  for (const row of moving) {
    const rows = applyOp(now, { type: "deleteRow", rowId: row.id }).find((s) => s.id === target.id)!.rows;
    const found = rows.findIndex((r) => r.id === (previous ?? next?.id));
    const index = previous ? found + 1 : found === -1 ? rows.length : found;
    const op: Op = { type: "moveRow", rowId: row.id, sectionId: target.id, index };
    ops.push(op);
    now = applyOp(now, op);
    previous = row.id;
  }
  return sameOrder(sections, now) ? [] : ops;
}

const order = (sections: Section[]) => sections.map((s) => `${s.id}:${s.rows.map((r) => r.id).join()}`).join("|");
const sameOrder = (a: Section[], b: Section[]) => order(a) === order(b);

/** Moves each row one place up (-1) or down (1), into the next group at a group's edge. */
export function shiftRowsOps(sections: Section[], ids: ReadonlySet<string>, step: -1 | 1): Op[] {
  const moving = rowsInOrder(sections, ids);
  if (step === 1) moving.reverse();

  const ops: Op[] = [];
  let now = sections;
  for (const row of moving) {
    const { section, index } = findRow(now, row.id)!;
    const neighbour = section.rows[index + step];
    let op: Op;
    if (neighbour) {
      // Held back by a picked row that couldn't move either.
      if (ids.has(neighbour.id)) continue;
      op = { type: "moveRow", rowId: row.id, sectionId: section.id, index: index + step };
    } else {
      const group = now[now.indexOf(section) + step];
      if (!group) continue;
      op = { type: "moveRow", rowId: row.id, sectionId: group.id, index: step === -1 ? group.rows.length : 0 };
    }
    ops.push(op);
    now = applyOp(now, op);
  }
  return ops;
}

/** A copy of each row, just below the one it was copied from. */
export function duplicateRowsOps(sections: Section[], ids: ReadonlySet<string>): Op[] {
  const ops: Op[] = [];
  let now = sections;
  for (const row of rowsInOrder(sections, ids)) {
    const { section, index } = findRow(now, row.id)!;
    const op: Op = { type: "addRow", sectionId: section.id, index: index + 1, row: { ...structuredClone(row), id: newId() } };
    ops.push(op);
    now = applyOp(now, op);
  }
  return ops;
}

/** The sheet's text size: the one most of its text cells have. */
export function sheetTextSize(sections: Section[], cells: readonly FillCell[]): number {
  const counts = new Map<number, number>();
  for (const row of sections.flatMap((s) => s.rows)) {
    for (const cell of cells) {
      const size = row.formats?.[cell]?.size ?? BASE_SIZE;
      counts.set(size, (counts.get(size) ?? 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? BASE_SIZE;
}

/** The sheet as it is shown and downloaded: every cell at the one size, including ones sized singly before. */
export function evenSizes(sections: Section[], cells: readonly FillCell[]): Section[] {
  const size = sheetTextSize(sections, cells);
  return sections.map((s) => ({ ...s, rows: s.rows.map((row) => withTextSize(row, cells, size)) }));
}

/** The row with the text of all its cells at `size`; the rest of their formatting is kept. */
export function withTextSize(row: Row, cells: readonly FillCell[], size: number): Row {
  const formats: CellFormats = { ...row.formats };
  for (const cell of cells) {
    const { size: _old, ...rest } = formats[cell] ?? {};
    const format: CellFormat = size === BASE_SIZE ? rest : { ...rest, size };
    if (Object.keys(format).length) formats[cell] = format;
    else delete formats[cell];
  }
  return { ...row, formats };
}

/** Sets the text of every cell on the sheet to one size. Rows already at it are left alone. */
export function textSizeOps(sections: Section[], cells: readonly FillCell[], size: number): Op[] {
  return sections
    .flatMap((s) => s.rows)
    .flatMap((row): Op[] =>
      cells.every((cell) => (row.formats?.[cell]?.size ?? BASE_SIZE) === size)
        ? []
        : [{ type: "updateRow", rowId: row.id, patch: { formats: withTextSize(row, cells, size).formats } }]
    );
}
