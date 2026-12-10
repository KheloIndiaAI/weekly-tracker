import { describe, expect, it } from "vitest";
import { pageCount, pageNumbers, pageSections } from "./paging";
import { blankRow } from "./sheet";

const section = (id: string, count: number) => ({ id, component: id, rows: Array.from({ length: count }, (_, i) => blankRow({ task: `${id}${i + 1}` })) });
const sheet = [section("a", 3), section("empty", 0), section("b", 4), section("new", 0)];
const shown = (start: number, size: number) => pageSections(sheet, start, size).map((s) => [s.id, s.rows.map((r) => r.task).join(" ")]);

describe("paging", () => {
  it("cuts a sheet by rows, repeating a split group and keeping empty ones in place", () => {
    expect(shown(0, 3)).toEqual([["a", "a1 a2 a3"]]);
    expect(shown(3, 3)).toEqual([["empty", ""], ["b", "b1 b2 b3"]]);
    expect(shown(6, 3)).toEqual([["b", "b4"], ["new", ""]]);
    expect(pageSections(sheet, 6, 3)[0].total).toBe(4);
    expect(pageSections([section("only", 0)], 0, 10)).toHaveLength(1);
  });

  it("numbers the pages, leaving out the middle of long runs", () => {
    expect(pageCount(0, 10)).toBe(1);
    expect(pageCount(21, 10)).toBe(3);
    expect(pageNumbers(1, 3)).toEqual([1, 2, 3]);
    expect(pageNumbers(1, 12)).toEqual([1, 2, 3, 4, 5, "gap", 12]);
    expect(pageNumbers(6, 12)).toEqual([1, "gap", 5, 6, 7, "gap", 12]);
    expect(pageNumbers(12, 12)).toEqual([1, "gap", 8, 9, 10, 11, 12]);
  });
});
