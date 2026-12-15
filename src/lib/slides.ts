// The sheet seen as a slide deck: one slide for each row. The screen and the PowerPoint file share this layout.

import type { Comment } from "./comments";
import { groupTones, type FillCell, type Row, type Section } from "./sheet";

export interface Slide {
  sectionId: string;
  /** The group's name, which heads the slide. */
  title: string;
  row: Row;
  /** The group's colour, as on the sheet: "tone-1" onwards. */
  tone?: string;
}

/** `tones`: taken from the whole sheet when only some of its rows are shown, so a group keeps its colour. */
export const slidesOf = (sections: Section[], tones = groupTones(sections)): Slide[] =>
  sections.flatMap((section) => section.rows.map((row) => ({ sectionId: section.id, title: section.component, row, tone: tones.get(section.component) })));

/**
 * The slides picked after a click. With Shift it is every slide from `from`, where the picking started, to the one
 * clicked, added to those already picked if Ctrl is held too; otherwise the one clicked is taken or left.
 */
export function pickSlides(ids: string[], picked: ReadonlySet<string>, from: string, to: string, keys: { shift: boolean; ctrl: boolean }): Set<string> {
  if (!keys.shift) {
    const next = new Set(picked);
    if (!next.delete(to)) next.add(to);
    return next;
  }
  const end = ids.indexOf(to);
  const start = ids.indexOf(from);
  const range = ids.slice(Math.min(start < 0 ? end : start, end), Math.max(start, end) + 1);
  return new Set(keys.ctrl ? [...picked, ...range] : range);
}

export const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];

/** The next size up or down; the same one when there is no further to go. */
export const stepZoom = (zoom: number, step: -1 | 1): number => ZOOM_STEPS[ZOOM_STEPS.indexOf(zoom) + step] ?? zoom;

/** A place on the slide, in percent of its width and height. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const SLIDE_LAYOUT = {
  title: { x: 0, y: 1.3, w: 100, h: 12.7 },
  sub: { x: 3.2, y: 15.5, w: 66, h: 7 },
  marks: { x: 70, y: 15.5, w: 26.8, h: 7 },
  comment: { x: 3.2, y: 76.5, w: 93.6, h: 16.5 },
  footer: { x: 3.2, y: 93.5, w: 60, h: 5 },
  number: { x: 76.8, y: 93.5, w: 20, h: 5 },
} satisfies Record<string, Box>;

const column = (x: number) => ({ heading: { x, y: 23.5, w: 30.6, h: 6.5 }, box: { x, y: 30, w: 30.6, h: 45 } });

export const SLIDE_COLUMNS: { cell: Extract<FillCell, "task" | "status" | "nextSteps">; label: string; heading: Box; box: Box }[] = [
  { cell: "task", label: "Description", ...column(3.2) },
  { cell: "status", label: "Current status", ...column(34.7) },
  { cell: "nextSteps", label: "Next action", ...column(66.2) },
];

export const COMMENT_LABEL = "Action / comment";

/** What a row's comment bar says: its open comments, or else the one last resolved. */
export function commentLine(comments: Comment[], rowId: string): { text: string; resolvedBy: string | null } {
  const own = comments.filter((c) => c.rowId === rowId);
  const open = own.filter((c) => !c.resolvedAt);
  if (open.length) return { text: open.map((c) => c.body).join("\n"), resolvedBy: null };
  const last = own.at(-1);
  return { text: last?.body ?? "", resolvedBy: last?.resolvedBy ?? null };
}

/**
 * The largest text size, in points, at which the text is likely to fit a box of this size, in points.
 * Worked out from the length of the text, as a file can't measure how it will wrap.
 */
export function fitSize(text: string, width: number, height: number, size: number, least = 6): number {
  for (let at = size; at > least; at -= 0.5) {
    const perLine = Math.max(1, Math.floor(width / (at * 0.48)));
    const lines = text.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / perLine)), 0);
    if (lines * at * 1.22 <= height) return at;
  }
  return least;
}
