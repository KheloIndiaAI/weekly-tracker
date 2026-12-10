import { describe, expect, it } from "vitest";
import { calendar, describeRows, instructions, parseExtraction, replySchema, splitNote } from "./ai-rows";

const note = "CEO TOPS meeting held on 9 December. Minutes to be drafted. Send the DPR by Friday.";

const reply = (rows: unknown[], summary = "Found items.") => JSON.stringify({ summary, rows });
const row = (over: Record<string, unknown> = {}) => ({
  group: "Meetings",
  component: "CEO TOPS Meeting",
  task: "Discussion on the proposal",
  responsibility: "",
  status: "Meeting held on 9 December",
  nextSteps: "Draft the minutes",
  sourceQuote: "CEO TOPS meeting held on 9 December",
  ...over,
});

describe("parseExtraction", () => {
  it("reads rows and keeps a quote that really appears in the note", () => {
    const result = parseExtraction(reply([row()]), note)!;
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toEqual({ ...row(), sourceQuote: "CEO TOPS meeting held on 9 December" });
  });

  it("drops a quote that was not said, and fields the sheet doesn't have", () => {
    const result = parseExtraction(reply([row({ sourceQuote: "something invented", extra: "x" })]), note)!;
    expect(result.rows[0].sourceQuote).toBeNull();
    expect("extra" in result.rows[0]).toBe(false);
  });

  it("ignores empty rows but still reports 'nothing found' as an empty list", () => {
    const empty = row({ component: "", task: "", status: "", nextSteps: "" });
    expect(parseExtraction(reply([empty]), note)!.rows).toEqual([]);
    expect(parseExtraction(reply([]), note)!.rows).toEqual([]);
  });

  it("returns null when the reply can't be read, so failure is not mistaken for nothing to add", () => {
    expect(parseExtraction("not json", note)).toBeNull();
    expect(parseExtraction(JSON.stringify({ summary: "x" }), note)).toBeNull();
  });
});

describe("splitNote", () => {
  it("leaves a short note whole and cuts a long one at sentence ends", () => {
    expect(splitNote("Short note.")).toEqual(["Short note."]);
    const long = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} is here.`).join(" ");
    const parts = splitNote(long, 200);
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.every((p) => p.length <= 200)).toBe(true);
    expect(parts.join(" ").replace(/\s+/g, " ")).toBe(long);
  });
});

describe("prompt", () => {
  it("spells out the dates, so weekdays are never worked out by the model", () => {
    const text = calendar("2026-12-10");
    expect(text).toContain("Thursday 2026-12-10 (today, aaj)");
    expect(text).toContain("Friday 2026-12-11 (tomorrow, kal)");
  });

  it("lists the existing groups and the layout's columns", () => {
    const activity = instructions("activity", "2026-12-10", ["Meetings & Coordination"]);
    expect(activity).toContain("- Meetings & Coordination");
    expect(activity).toContain("component: the activity's own short name");
    expect(instructions("tracker", "2026-12-10", [])).toContain("the immediate action or task");
  });

  it("asks the model only for the columns the sheets have", () => {
    const fields = ["group", "component", "task", "responsibility", "status", "nextSteps", "sourceQuote"];
    expect(replySchema.properties.rows.items.required).toEqual(fields);
    expect(Object.keys(replySchema.properties.rows.items.properties)).toEqual(fields);
    expect(replySchema.properties.updates.items.required).toEqual(["ref", "responsibility", "status", "nextSteps", "sourceQuote"]);
  });
});

describe("updates to existing rows", () => {
  const change = (over: Record<string, unknown> = {}) => ({
    ref: "R2",
    responsibility: "",
    status: "Meeting held on 9 December",
    nextSteps: "",
    sourceQuote: "CEO TOPS meeting held on 9 December",
    ...over,
  });
  const both = (updates: unknown[]) => JSON.stringify({ summary: "x", rows: [], updates });

  it("keeps updates for rows that exist and drops unknown references and empty changes", () => {
    const result = parseExtraction(both([change(), change({ ref: "R99" }), change({ status: "" })]), note, ["R1", "R2"])!;
    expect(result.updates).toHaveLength(1);
    expect(result.updates[0]).toMatchObject({ ref: "R2", status: "Meeting held on 9 December" });
  });

  it("reads a reply that has no updates at all, and a change of responsibility alone", () => {
    expect(parseExtraction(JSON.stringify({ summary: "x", rows: [] }), note)!.updates).toEqual([]);
    const result = parseExtraction(both([change({ status: "", responsibility: "Sh Jeevan Babu" })]), note, ["R2"])!;
    expect(result.updates[0]).toMatchObject({ responsibility: "Sh Jeevan Babu" });
  });

  it("lists existing rows in the prompt only when there are some", () => {
    const rows = [{ ref: "R1", group: "Meetings", component: "CEO TOPS", task: "Discuss the proposal", responsibility: "", status: "Not started", nextSteps: "" }];
    expect(describeRows("activity", rows)).toBe("R1 | Meetings | CEO TOPS | Discuss the proposal | status: Not started");
    expect(describeRows("tracker", rows)).toBe("R1 | Meetings | CEO TOPS | Discuss the proposal | responsibility:  | status: Not started");
    expect(instructions("activity", "2026-12-10", ["Meetings"], rows)).toContain("Updating existing rows");
    expect(instructions("activity", "2026-12-10", ["Meetings"])).not.toContain("Updating existing rows");
  });
});
