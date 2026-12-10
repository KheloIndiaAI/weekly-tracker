// Searching sheets: one row at a time on a sheet, and across every PMU's latest sheet for the super admin.
import { rowTitle, type Entry } from "./tracking";
import { PMUS, type PmuId } from "./users";

const plain = (text: string) => text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();

const wordsOf = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

/** Whether the text has every word of the query, in any order. An empty query matches everything. */
export function matchesWords(text: string, query: string): boolean {
  const hay = plain(text).toLowerCase();
  return wordsOf(query).every((word) => hay.includes(word));
}

export interface SearchHit {
  pmu: PmuId;
  weekOf: string;
  rowId: string;
  /** Position in its PMU's sheet, as the sheet numbers it. */
  serial: number;
  section: string;
  title: string;
  /** The part of the row where the first word was found. */
  snippet: string;
}

const SNIPPET_BEFORE = 30;
const SNIPPET_LENGTH = 120;

function snippetOf(fields: string[], word: string): string {
  for (const field of fields.map(plain)) {
    const at = field.toLowerCase().indexOf(word);
    if (at < 0) continue;
    const from = Math.max(at - SNIPPET_BEFORE, 0);
    const part = field.slice(from, from + SNIPPET_LENGTH);
    return `${from > 0 ? "…" : ""}${part}${from + SNIPPET_LENGTH < field.length ? "…" : ""}`;
  }
  return "";
}

/** Every row on the PMUs' latest sheets that has all the words, in sheet order. */
export function searchSheets(entries: Pick<Entry, "pmu" | "latest">[], query: string): SearchHit[] {
  const [first] = wordsOf(query);
  if (!first) return [];
  const hits: SearchHit[] = [];
  for (const { pmu, latest } of entries) {
    if (!latest) continue;
    let serial = 0;
    for (const section of latest.sections) {
      for (const row of section.rows) {
        serial++;
        // The row's own text comes first, so the snippet shows it in preference to the group's name.
        const fields = [row.component, row.task, row.responsibility, row.status, row.nextSteps, section.component];
        if (!matchesWords(fields.join("\n"), query)) continue;
        hits.push({
          pmu,
          weekOf: latest.weekOf,
          rowId: row.id,
          serial,
          section: plain(section.component),
          title: rowTitle(row, PMUS[pmu].layout),
          snippet: snippetOf(fields, first),
        });
      }
    }
  }
  return hits;
}
