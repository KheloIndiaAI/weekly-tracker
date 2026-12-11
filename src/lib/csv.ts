/** The rows and fields of a CSV file. Fields in quotes may hold the separator, quotes ("") and line breaks. */
export function parseCsv(text: string): string[][] {
  const first = text.slice(0, text.search(/\r?\n|$/));
  // The separator is whichever of these the first line uses most.
  const separator = [",", ";", "\t"].map((mark) => ({ mark, count: first.split(mark).length })).sort((a, b) => b.count - a.count)[0].mark;
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') value += c;
      else if (text[i + 1] === '"') value += text[++i];
      else quoted = false;
    } else if (c === '"' && value === "") {
      quoted = true;
    } else if (c === separator) {
      row.push(value);
      value = "";
    } else if (c === "\n") {
      row.push(value);
      rows.push(row);
      row = [];
      value = "";
    } else if (c !== "\r") {
      value += c;
    }
  }
  if (value || row.length) rows.push([...row, value]);
  return rows;
}

/** Text from a CSV file's bytes. Excel on Windows often saves in its older encoding rather than UTF-8. */
export function decodeCsv(file: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(file).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(file);
  }
}
