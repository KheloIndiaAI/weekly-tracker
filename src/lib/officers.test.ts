import { describe, expect, it } from "vitest";
import { isResponsible, officersOf, UNASSIGNED } from "./officers";

const row = (responsibility: string) => ({ responsibility });

describe("officers", () => {
  const rows = [
    row("Sh. Jeevan Babu / Sh OP Chanchal"),
    row("Sh Jeevan Babu / Sh O.P. Chanchal"),
    row("Sh. Jeevan Babu,\nSmt. Hima Bindu"),
    row(""),
    row("-"),
  ];

  it("lists each person once, however their name is punctuated, with the rows naming them", () => {
    expect(officersOf(rows).map((o) => [o.name, o.rows])).toEqual([
      ["Smt. Hima Bindu", 1],
      ["Sh. Jeevan Babu", 3],
      ["Sh OP Chanchal", 2],
    ]);
  });

  it("finds the rows of one person, and the rows naming nobody", () => {
    expect(rows.filter((r) => isResponsible(r, "opchanchal"))).toHaveLength(2);
    expect(rows.filter((r) => isResponsible(r, UNASSIGNED))).toHaveLength(2);
  });
});
