/** Bold phrases inside a cell are written **like this**, so they survive editing as plain text. */
export interface Run {
  text: string;
  bold: boolean;
}

export function toRuns(value: string): Run[] {
  const runs: Run[] = [];
  const pattern = /\*\*([\s\S]+?)\*\*/g;
  let last = 0;
  for (const match of value.matchAll(pattern)) {
    if (match.index > last) runs.push({ text: value.slice(last, match.index), bold: false });
    runs.push({ text: match[1], bold: true });
    last = match.index + match[0].length;
  }
  if (last < value.length) runs.push({ text: value.slice(last), bold: false });
  return runs;
}

/** Joins runs back into text with ** markers, keeping spaces outside the markers. */
export function fromRuns(runs: Run[]): string {
  const merged: Run[] = [];
  for (const run of runs) {
    const prev = merged[merged.length - 1];
    if (prev && prev.bold === run.bold) prev.text += run.text;
    else merged.push({ ...run });
  }
  return merged
    .map(({ text, bold }) => {
      if (!bold || !text.trim()) return text;
      const [, lead, core, trail] = text.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
      return `${lead}**${core}**${trail}`;
    })
    .join("");
}

export function stripBold(value: string): string {
  return value.replace(/\*\*([\s\S]+?)\*\*/g, "$1");
}
