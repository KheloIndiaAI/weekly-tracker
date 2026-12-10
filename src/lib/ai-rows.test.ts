import { describe, expect, it } from "vitest";
import { calendar, instructions, parseExtraction, splitNote } from "./ai-rows";

const note = "CEO TOPS meeting held on 9 December. Minutes to be drafted. Send the DPR by Friday.";

const reply = (rows: unknown[], summary = "Found items.") => JSON.stringify({ summary, rows });
const row = (over: Record<string, unknown> = {}) => ({
  group: "Meetings",
  component: "CEO TOPS Meeting",
  task: "Discussion on the proposal",
  owner: "",
  responsibility: "",
  priority: "",
  dueDate: null,
  status: "Meeting held on 9 December",
  nextSteps: "Draft the minutes",
  sourceQuote: "CEO TOPS meeting held on 9 December",
  ...over,
});

describe("parseExtraction", () => {
  it("reads rows and keeps a quote that really appears in the note", () => {
    const result = parseExtraction(reply([row()]), note)!;
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({ group: "Meetings", component: "CEO TOPS Meeting", priority: null, dueDate: null });
    expect(result.rows[0].sourceQuote).toBe("CEO TOPS meeting held on 9 December");
  });

  it("drops a quote that was not said, and an impossible date", () => {
    const result = parseExtraction(reply([row({ sourceQuote: "something invented", dueDate: "2026-02-31" })]), note)!;
    expect(result.rows[0].sourceQuote).toBeNull();
    expect(result.rows[0].dueDate).toBeNull();
  });

  it("accepts a real date and a priority in any case", () => {
    const result = parseExtraction(reply([row({ dueDate: "2026-12-11", priority: "high" })]), note)!;
    expect(result.rows[0]).toMatchObject({ dueDate: "2026-12-11", priority: "High" });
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
});
