// The officers and teams named in "Responsibility (Officer / Team)", for filtering the sheet by one of them.
import type { Row } from "./sheet";

/** The choice for rows where nobody is named. No name can produce it, as a name's key has only letters and digits. */
export const UNASSIGNED = "-";

export interface Officer {
  key: string;
  /** The spelling used most on the sheet. */
  name: string;
  rows: number;
}

const HONORIFIC = /^(sh|shri|smt|ms|mrs|mr|dr|kum)\b\.?\s*/i;

/** One cell often names several people, separated by "/", a comma or a new line. */
const names = (responsibility: string) =>
  responsibility
    .split(/[/,;\n]+/)
    .map((name) => name.replace(/\*\*/g, "").replace(/\s+/g, " ").trim())
    .filter((name) => name && name !== "-");

/** "Sh. O.P. Chanchal" and "Sh OP Chanchal" are the same person. */
const keyOf = (name: string) => name.replace(HONORIFIC, "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");

const keys = (row: Pick<Row, "responsibility">) => names(row.responsibility).map(keyOf).filter(Boolean);

/** Everyone named on the rows, in alphabetical order of their names without titles. */
export function officersOf(rows: Pick<Row, "responsibility">[]): Officer[] {
  const found = new Map<string, { rows: number; spellings: Map<string, number> }>();
  for (const row of rows) {
    const counted = new Set<string>();
    for (const name of names(row.responsibility)) {
      const key = keyOf(name);
      if (!key) continue;
      const entry = found.get(key) ?? { rows: 0, spellings: new Map<string, number>() };
      entry.spellings.set(name, (entry.spellings.get(name) ?? 0) + 1);
      if (!counted.has(key)) entry.rows++;
      counted.add(key);
      found.set(key, entry);
    }
  }
  return [...found]
    .map(([key, { rows: count, spellings }]) => ({ key, rows: count, name: [...spellings].sort((a, b) => b[1] - a[1])[0][0] }))
    .sort((a, b) => a.name.replace(HONORIFIC, "").localeCompare(b.name.replace(HONORIFIC, "")));
}

export function isResponsible(row: Pick<Row, "responsibility">, key: string): boolean {
  const named = keys(row);
  return key === UNASSIGNED ? named.length === 0 : named.includes(key);
}
