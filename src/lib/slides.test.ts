import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import type { Comment } from "./comments";
import { buildPptx, type PptxSlide } from "./pptx";
import { blankRow } from "./sheet";
import { commentLine, fitSize, pickSlides, slidesOf, stepZoom } from "./slides";

const comment = (id: string, body: string, resolved = false): Comment => ({
  id,
  rowId: "r1",
  body,
  author: "JS",
  createdAt: "2026-12-07T00:00:00.000Z",
  resolvedAt: resolved ? "2026-12-08T00:00:00.000Z" : null,
  resolvedBy: resolved ? "SGM" : null,
});

describe("slides", () => {
  it("makes one slide for each row, under its group's name", () => {
    const rows = [blankRow({ task: "a" }), blankRow({ task: "b" })];
    const slides = slidesOf([
      { id: "s1", component: "India Expo-2027", rows },
      { id: "s2", component: "Empty group", rows: [] },
    ]);
    expect(slides.map((s) => [s.title, s.row.task])).toEqual([
      ["India Expo-2027", "a"],
      ["India Expo-2027", "b"],
    ]);
  });

  it("keeps each group's colour from the sheet, even when only some groups are shown", () => {
    const all = [
      { id: "s1", component: "One", rows: [blankRow()] },
      { id: "s2", component: "Two", rows: [blankRow()] },
    ];
    expect(slidesOf(all).map((s) => s.tone)).toEqual(["tone-1", "tone-2"]);
    const tones = new Map([["Two", "tone-2"]]);
    expect(slidesOf(all.slice(1), tones).map((s) => s.tone)).toEqual(["tone-2"]);
  });

  it("picks a run of slides with Shift, and single ones with Ctrl", () => {
    const ids = ["1", "2", "3", "4", "5"];
    const shift = { shift: true, ctrl: false };
    const ctrl = { shift: false, ctrl: true };
    expect([...pickSlides(ids, new Set(), "2", "4", shift)]).toEqual(["2", "3", "4"]);
    expect([...pickSlides(ids, new Set(["2", "3", "4"]), "2", "1", shift)]).toEqual(["1", "2"]);
    expect([...pickSlides(ids, new Set(["1"]), "3", "4", { shift: true, ctrl: true })]).toEqual(["1", "3", "4"]);
    expect([...pickSlides(ids, new Set(["1"]), "4", "4", ctrl)]).toEqual(["1", "4"]);
    expect([...pickSlides(ids, new Set(["1", "4"]), "4", "4", ctrl)]).toEqual(["1"]);
    expect([...pickSlides(ids, new Set(), "gone", "3", shift)]).toEqual(["3"]);
  });

  it("zooms a step at a time and stops at either end", () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1, -1)).toBe(0.75);
    expect(stepZoom(2, 1)).toBe(2);
    expect(stepZoom(0.5, -1)).toBe(0.5);
  });

  it("shows a row's open comments, or else the one last resolved", () => {
    expect(commentLine([comment("1", "old", true), comment("2", "new")], "r1")).toEqual({ text: "new", resolvedBy: null });
    expect(commentLine([comment("1", "old", true)], "r1")).toEqual({ text: "old", resolvedBy: "SGM" });
    expect(commentLine([comment("1", "old")], "r2")).toEqual({ text: "", resolvedBy: null });
  });

  it("makes a long text smaller, down to the least size", () => {
    expect(fitSize("Short", 260, 220, 18)).toBe(18);
    expect(fitSize("word ".repeat(150), 260, 220, 18)).toBeLessThan(18);
    expect(fitSize("word ".repeat(5000), 260, 220, 18)).toBe(6);
  });
});

describe("the PowerPoint file", () => {
  const slide = (row: PptxSlide["row"], over: Partial<PptxSlide> = {}): PptxSlide => ({
    sectionId: "s1",
    title: "Venue & stalls",
    row,
    priority: false,
    comment: { text: "", resolvedBy: null },
    ...over,
  });

  const parts = async (deck: PptxSlide[]) => {
    const zip = await JSZip.loadAsync(await (await buildPptx(deck, "SGM · week")).arrayBuffer());
    const read = (path: string) => zip.file(path)!.async("string");
    return { zip, read };
  };

  it("has a slide for each row, with every part it points to", async () => {
    const { zip, read } = await parts([slide(blankRow()), slide(blankRow())]);
    for (const path of Object.keys(zip.files).filter((p) => p.endsWith(".rels"))) {
      const from = path.replace("_rels/", "").replace(".rels", "");
      for (const [, target] of (await read(path)).matchAll(/Target="([^"]+)"/g)) {
        const resolved = new URL(target, `file:///${from}`).pathname.slice(1);
        expect(zip.file(resolved), `${path} → ${target}`).not.toBeNull();
      }
    }
    expect((await read("ppt/presentation.xml")).match(/<p:sldId /g)).toHaveLength(2);
    expect((await read("[Content_Types].xml")).match(/slides\/slide\d\.xml/g)).toHaveLength(2);
  });

  it("names the files attached to a row, by their box or at the foot", async () => {
    const { read } = await parts([slide(blankRow(), { files: { status: ["Letter.pdf"], component: ["Plan.docx"], task: [] } })]);
    const xml = await read("ppt/slides/slide1.xml");
    expect(xml).toContain("Files: Letter.pdf");
    expect(xml).toContain("Component files: Plan.docx");
    expect(xml.match(/Files: /g)).toHaveLength(1);
  });

  it("colours each slide as its group is coloured on the sheet", async () => {
    const { read } = await parts([slide(blankRow(), { tone: "tone-3" })]);
    const xml = await read("ppt/slides/slide1.xml");
    expect(xml).toContain('<a:srgbClr val="9A70EE"/>');
    expect(xml).toContain('<a:srgbClr val="595959"/>');
  });

  it("carries the text, its lettering and fills, safely escaped", async () => {
    const row = blankRow({
      component: "Stalls <A>",
      task: 'Book the **main** hall & "annexe"',
      status: "Line one\nLine two",
      highlight: "green",
      formats: { task: { italic: true, color: "#c00000", align: "center" } },
    });
    const { read } = await parts([slide(row, { priority: true, comment: { text: "Expedite", resolvedBy: "SGM" } })]);
    const xml = await read("ppt/slides/slide1.xml");
    expect(xml).toContain("Venue &amp; stalls");
    expect(xml).toContain("Stalls &lt;A&gt;");
    expect(xml).toContain('b="1" i="1" dirty="0"><a:solidFill><a:srgbClr val="C00000"/></a:solidFill></a:rPr><a:t>main</a:t>');
    expect(xml).toContain("&amp; &quot;annexe&quot;");
    expect(xml).not.toContain("**");
    expect(xml).toContain('<a:srgbClr val="E2EFDA"/>');
    expect(xml).toContain('algn="ctr"');
    expect(xml).toContain("★ Priority");
    expect(xml).toContain("✓ Done");
    expect(xml).toContain("✓ Resolved by SGM");
    expect(balanced(xml)).toBe(true);
  });
});

/** Every opened tag is closed again, in order. */
function balanced(xml: string): boolean {
  const open: string[] = [];
  for (const [, close, name, self] of xml.matchAll(/<(\/?)([A-Za-z][\w:]*)[^>]*?(\/?)>/g)) {
    if (close) {
      if (open.pop() !== name) return false;
    } else if (!self) open.push(name);
  }
  return open.length === 0;
}
