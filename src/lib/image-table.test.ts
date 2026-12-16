import { describe, expect, it } from "vitest";
import { analysePicture, estimateSkew, grayscale, toPage, type Word } from "./image-table";
import { sheetFromPages } from "./pdf";

const WIDTH = 1600;
const HEIGHT = 600;
const XS = [100, 250, 550, 1100, 1500];
const YS = [100, 180, 300, 420];

/** A white picture of an empty table, with one yellow cell. `slope` tilts it. */
function picture(slope = 0) {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255);
  const paint = (x: number, y: number, [r, g, b]: number[]) => data.set([r, g, b, 255], (Math.round(y + x * slope) * WIDTH + x) * 4);
  for (let y = YS[1]; y < YS[2]; y++) for (let x = XS[2]; x < XS[3]; x++) paint(x, y, [255, 230, 0]);
  for (const y of YS) for (let x = XS[0]; x <= XS[4]; x++) for (let t = 0; t < 3; t++) paint(x, y + t, [0, 0, 0]);
  for (const x of XS) for (let y = YS[0]; y <= YS[3]; y++) for (let t = 0; t < 3; t++) paint(x + t, y, [0, 0, 0]);
  return data;
}

const word = (text: string, x: number, y: number): Word => ({ text, x0: x, y0: y - 20, x1: x + text.length * 14, y1: y + 6, baseline: y, height: 28 });

describe("pictures of a sheet", () => {
  const analysis = analysePicture(picture(), WIDTH, HEIGHT);

  it("finds the borders and the colours, and paints the borders out of the copy to read", () => {
    expect(analysis.across.map((line) => Math.round(line.at))).toEqual(YS.map((y) => y + 1));
    expect(analysis.down.map((line) => Math.round(line.at))).toEqual(XS.map((x) => x + 1));
    expect(analysis.fills.some((fill) => fill.hex.startsWith("ffe6"))).toBe(true);
    // Under a border, and in the middle of the yellow cell, there is nothing left to read.
    expect(analysis.plain[(YS[1] + 1) * WIDTH + 400]).toBe(255);
    expect(analysis.plain[240 * WIDTH + 800]).toBe(255);
  });

  it("reads the words into their cells", () => {
    const words = [
      ...["Component", "Task", "Status"].map((text, i) => word(text, XS[i] + 20, 150)),
      word("Next", XS[3] + 20, 150),
      word("Steps", XS[3] + 90, 150),
      word("Portal", XS[0] + 20, 220),
      word("Send", XS[1] + 20, 220),
      word("letter", XS[1] + 90, 220),
      word("Sent", XS[2] + 20, 220),
      word("Review", XS[1] + 20, 340),
      word("|", XS[2] + 5, 340),
    ];
    const result = sheetFromPages([{ ...toPage(analysis, words, WIDTH), scanned: true }], "tracker");
    const rows = result.sections.flatMap((section) => section.rows);
    expect(rows.map((r) => r.task)).toEqual(["Send letter", "Review"]);
    expect(rows[0]).toMatchObject({ status: "Sent", fills: { status: "yellow" } });
    expect(rows[1].status).toBe("");
    expect(result.warnings?.[0]).toContain("picture");
  });

  it("finds the borders of a header filled dark, whose lines are lighter than the fill", () => {
    const data = picture();
    // Fill the header dark, with mid grey borders between its cells and around it, as the app's own sheets have.
    for (let y = YS[0]; y < YS[1] + 3; y++) {
      for (let x = XS[0]; x < XS[4] + 3; x++) {
        const border = y < YS[0] + 3 || y >= YS[1] || XS.some((at) => x >= at && x < at + 3);
        const level = border ? 128 : 89;
        data.set([level, level, level, 255], (y * WIDTH + x) * 4);
      }
    }

    const found = analysePicture(data, WIDTH, HEIGHT);

    const middle = (YS[0] + YS[1]) / 2;
    const uprights = found.down.filter((line) => line.from < middle && line.to > middle).map((line) => line.at);
    expect(XS.every((x) => uprights.some((at) => Math.abs(at - x - 1) <= 4))).toBe(true);
    expect([YS[0], YS[1]].every((y) => found.across.some((line) => Math.abs(line.at - y - 1) <= 4))).toBe(true);
  });

  it("measures how far a photo is turned", () => {
    const tilted = grayscale(picture(0.03), WIDTH, HEIGHT);
    expect(estimateSkew(tilted, WIDTH, HEIGHT)).toBeCloseTo(1.72, 0);
  });
});
