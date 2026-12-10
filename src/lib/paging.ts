// Splitting lists and sheets into pages.
import type { Section } from "./sheet";

export const PAGE_SIZES = [10, 25, 50];
/** How many rows a page holds until the person picks another number. */
export const DEFAULT_PAGE_SIZE = 25;

export const pageCount = (total: number, size: number) => Math.max(1, Math.ceil(total / size));

export interface PagedSection extends Section {
  /** Set on one page of a group: how many rows the whole group has. */
  total?: number;
}

/** The page numbers to offer, with gaps left out of long runs: 1 … 4 5 6 … 12. */
export function pageNumbers(page: number, count: number): (number | "gap")[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
  // Always seven places, so the buttons don't shift about while paging.
  const from = Math.min(Math.max(page - 1, 3), count - 4);
  return [1, from > 3 ? "gap" : 2, from, from + 1, from + 2, from + 2 < count - 2 ? "gap" : count - 1, count];
}

/**
 * The part of a sheet from row `start` (counting from 0), `size` rows long. A group split across pages appears on
 * both, with `total` keeping its full number of rows. A group with no rows stays where it sits in the sheet.
 */
export function pageSections(sections: PagedSection[], start: number, size: number): PagedSection[] {
  const total = sections.reduce((sum, s) => sum + s.rows.length, 0);
  const end = start + size;
  const page: PagedSection[] = [];
  let offset = 0;
  for (const section of sections) {
    const from = offset;
    offset += section.rows.length;
    if (section.rows.length === 0) {
      if ((from >= start && from < end) || (from === total && end >= total)) page.push(section);
      continue;
    }
    const rows = section.rows.slice(Math.max(start - from, 0), Math.max(end - from, 0));
    if (rows.length) page.push({ ...section, rows, total: section.rows.length });
  }
  return page;
}
