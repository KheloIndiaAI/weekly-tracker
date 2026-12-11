// Reads a PMU sheet saved, printed or scanned as a PDF. The file stays on this device.
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { buildSections, type ImportResult } from "./import-rows";
import { PICTURE_WIDTH, readPictures, type Picture, type Progress } from "./ocr";
import { readTable, type PageContent } from "./pdf-table";
import type { Section } from "./sheet";
import type { Layout } from "./users";

const MAX_PAGES = 60;
/** Reading a scanned page takes several seconds. */
const MAX_SCANNED_PAGES = 20;

type Pdfjs = typeof import("pdfjs-dist");
type Matrix = [number, number, number, number, number, number];

// The PDF library is large, so it loads only when someone uploads a PDF.
async function loadPdfjs(): Promise<Pdfjs> {
  // The "legacy" build also runs on older phones and browsers.
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as Pdfjs;
  // Outside a browser (the tests) the library finds its own worker.
  if (typeof window !== "undefined") {
    pdfjs.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")).default;
  }
  return pdfjs;
}

/** The result of applying `b` and then `a`. */
const multiply = (a: Matrix, b: ArrayLike<number>): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];

const apply = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** A path's separate shapes, each as its corner points. */
function subpaths(data: ArrayLike<number>, m: Matrix): [number, number][][] {
  const paths: [number, number][][] = [];
  let path: [number, number][] = [];
  // The library packs a path as a command number followed by its coordinates: move, line, curve, quad, close.
  const COORDS = [2, 2, 6, 4, 0];
  for (let i = 0; i < data.length; ) {
    const command = data[i++];
    const size = COORDS[command];
    if (command === 0) {
      if (path.length) paths.push(path);
      path = [];
    }
    if (command === 4 && path.length) path.push(path[0]);
    else if (size) path.push(apply(m, data[i + size - 2], data[i + size - 1]));
    i += size;
  }
  if (path.length) paths.push(path);
  return paths;
}

interface State {
  ctm: Matrix;
  fill: string;
  stroke: string;
  clip: { x0: number; y0: number; x1: number; y1: number } | null;
  font: string;
  fontSize: number;
  charSpacing: number;
  wordSpacing: number;
  hScale: number;
  leading: number;
  rise: number;
}

interface FontInfo {
  name?: string;
  bold?: boolean;
  black?: boolean;
  fontMatrix?: number[];
}

interface GlyphData {
  unicode: string;
  width: number;
  isSpace: boolean;
}

const WHITE = "ffffff";

async function readPage(page: PDFPageProxy, OPS: Pdfjs["OPS"]): Promise<PageContent> {
  const { fnArray, argsArray } = await page.getOperatorList();

  const fonts = new Map<string, FontInfo>();
  for (let i = 0; i < fnArray.length; i++) {
    const name = fnArray[i] === OPS.setFont ? (argsArray[i][0] as string) : null;
    if (name && !fonts.has(name)) fonts.set(name, await new Promise<FontInfo>((resolve) => page.commonObjs.get(name, resolve)));
  }

  const content: PageContent = { glyphs: [], across: [], down: [], fills: [] };
  const filling = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const stroking = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);

  let state: State = {
    ctm: page.getViewport({ scale: 1 }).transform as Matrix,
    fill: "000000",
    stroke: "000000",
    clip: null,
    font: "",
    fontSize: 0,
    charSpacing: 0,
    wordSpacing: 0,
    hScale: 1,
    leading: 0,
    rise: 0,
  };
  const stack: State[] = [];
  let textMatrix: Matrix = [1, 0, 0, 1, 0, 0];
  let x = 0;
  let y = 0;
  let lineX = 0;
  let lineY = 0;
  let clipNext = false;

  const moveText = (dx: number, dy: number) => {
    x = lineX += dx;
    y = lineY += dy;
  };

  const showText = (glyphs: (GlyphData | number | null)[]) => {
    const font = fonts.get(state.font);
    const m = multiply(state.ctm, textMatrix);
    const size = Math.abs(state.fontSize) * Math.hypot(m[2], m[3]);
    const bold = Boolean(font?.bold || font?.black || /bold|black|heavy/i.test(font?.name ?? ""));
    const unit = font?.fontMatrix?.[0] ?? 0.001;
    let along = 0;
    for (const glyph of glyphs) {
      if (glyph === null) continue;
      if (typeof glyph === "number") {
        along -= (glyph * state.fontSize) / 1000;
        continue;
      }
      const width = glyph.width * state.fontSize * unit;
      const [left, baseline] = apply(m, x + along * state.hScale, y + state.rise);
      const [right] = apply(m, x + (along + width) * state.hScale, y + state.rise);
      let cx = (left + right) / 2;
      let cy = baseline - size * 0.3;
      // Text cut off by its cell is still that cell's text.
      const clip = state.clip;
      if (clip && (cx < clip.x0 || cx > clip.x1 || cy < clip.y0 || cy > clip.y1)) {
        cx = (clip.x0 + clip.x1) / 2;
        cy = (clip.y0 + clip.y1) / 2;
      }
      content.glyphs.push({
        // Joined letters such as "ﬁ" come back as the letters they stand for.
        ch: glyph.unicode.replace(/[ﬀ-ﬆ]/g, (c) => c.normalize("NFKC")),
        x: left,
        w: right - left,
        y: baseline,
        size,
        bold,
        color: state.fill,
        cx,
        cy,
      });
      along += width + state.charSpacing + (glyph.isSpace ? state.wordSpacing : 0);
    }
    x += along * state.hScale;
  };

  const drawPath = (op: number, data: ArrayLike<number> | null) => {
    if (!data) return;
    const shapes = subpaths(data, state.ctm);
    for (const points of shapes) {
      const xs = points.map((p) => p[0]);
      const ys = points.map((p) => p[1]);
      const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
      const [width, height] = [box.x1 - box.x0, box.y1 - box.y0];
      if (clipNext) {
        const old = state.clip;
        state.clip = old
          ? { x0: Math.max(old.x0, box.x0), x1: Math.min(old.x1, box.x1), y0: Math.max(old.y0, box.y0), y1: Math.min(old.y1, box.y1) }
          : box;
      }
      // Many programs draw a border as a very thin filled box rather than as a line.
      if (filling.has(op) && state.fill !== WHITE) {
        if (height <= 2.5 && width > 3) content.across.push({ at: (box.y0 + box.y1) / 2, from: box.x0, to: box.x1 });
        else if (width <= 2.5 && height > 3) content.down.push({ at: (box.x0 + box.x1) / 2, from: box.y0, to: box.y1 });
        else if (width > 2.5 && height > 2.5) content.fills.push({ ...box, hex: state.fill });
      }
      if (stroking.has(op) && state.stroke !== WHITE) {
        for (let i = 1; i < points.length; i++) {
          const [ax, ay] = points[i - 1];
          const [bx, by] = points[i];
          if (Math.abs(ay - by) < 0.5) content.across.push({ at: ay, from: Math.min(ax, bx), to: Math.max(ax, bx) });
          else if (Math.abs(ax - bx) < 0.5) content.down.push({ at: ax, from: Math.min(ay, by), to: Math.max(ay, by) });
        }
      }
    }
    clipNext = false;
  };

  const hex = (value: unknown, fallback: string) => (typeof value === "string" ? value.slice(1).toLowerCase() : fallback);

  for (let i = 0; i < fnArray.length; i++) {
    const args = argsArray[i];
    switch (fnArray[i]) {
      case OPS.save:
        stack.push({ ...state });
        break;
      case OPS.restore:
        state = stack.pop() ?? state;
        break;
      case OPS.transform:
        state.ctm = multiply(state.ctm, args);
        break;
      case OPS.paintFormXObjectBegin:
        stack.push({ ...state });
        if (args[0]) state.ctm = multiply(state.ctm, args[0]);
        break;
      case OPS.paintFormXObjectEnd:
        state = stack.pop() ?? state;
        break;
      case OPS.setFillRGBColor:
        state.fill = hex(args[0], state.fill);
        break;
      case OPS.setStrokeRGBColor:
        state.stroke = hex(args[0], state.stroke);
        break;
      case OPS.clip:
      case OPS.eoClip:
        clipNext = true;
        break;
      case OPS.constructPath:
        drawPath(args[0], args[1]?.[0] ?? null);
        break;
      case OPS.beginText:
        textMatrix = [1, 0, 0, 1, 0, 0];
        x = y = lineX = lineY = 0;
        break;
      case OPS.setTextMatrix:
        textMatrix = Array.from(args[0] as ArrayLike<number>) as Matrix;
        x = y = lineX = lineY = 0;
        break;
      case OPS.moveText:
        moveText(args[0], args[1]);
        break;
      case OPS.setLeadingMoveText:
        state.leading = args[1];
        moveText(args[0], args[1]);
        break;
      case OPS.setLeading:
        state.leading = -args[0];
        break;
      case OPS.nextLine:
        moveText(0, state.leading);
        break;
      case OPS.setFont:
        state.font = args[0];
        state.fontSize = args[1];
        break;
      case OPS.setCharSpacing:
        state.charSpacing = args[0];
        break;
      case OPS.setWordSpacing:
        state.wordSpacing = args[0];
        break;
      case OPS.setHScale:
        state.hScale = args[0] / 100;
        break;
      case OPS.setTextRise:
        state.rise = args[0];
        break;
      case OPS.showText:
        showText(args[0]);
        break;
    }
  }
  return content;
}

/** Puts a group that was printed in two places back together. */
function joinSameNames(sections: Section[]): Section[] {
  const byName = new Map<string, Section>();
  for (const section of sections) {
    const known = byName.get(section.component);
    if (known) known.rows.push(...section.rows);
    else byName.set(section.component, section);
  }
  return [...byName.values()];
}

const hasText = (page: PageContent) => page.glyphs.some((g) => g.ch.trim());

/** A page drawn as a picture, to be read like a photo. */
const pagePicture = (pdf: PDFDocumentProxy, number: number) => async (): Promise<Picture> => {
  const page = await pdf.getPage(number);
  const { width } = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: PICTURE_WIDTH / width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport }).promise;
  return { image: canvas, pageWidth: width };
};

async function readPages(file: ArrayBuffer, onProgress?: Progress): Promise<PageContent[]> {
  const pdfjs = await loadPdfjs();
  // The library takes the bytes it is given, so it gets its own copy.
  const task = pdfjs.getDocument({
    data: new Uint8Array(file.slice(0)),
    disableFontFace: true,
    fontExtraProperties: true,
    verbosity: 0,
    // Decoders for the pictures inside scanned PDFs, served by this app.
    wasmUrl: typeof window === "undefined" ? undefined : "/vendor/pdfjs/",
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PAGES) throw new Error(`That PDF has ${pdf.numPages} pages. Upload one week's sheet at a time.`);
    const pages: PageContent[] = [];
    for (let n = 1; n <= pdf.numPages; n++) pages.push(await readPage(await pdf.getPage(n), pdfjs.OPS));

    // Pages with nothing to copy are scans. They can only be read where there is a screen to draw them on.
    const scans = pages.flatMap((page, i) => (hasText(page) ? [] : [i]));
    if (scans.length && typeof window !== "undefined") {
      if (scans.length > MAX_SCANNED_PAGES) throw new Error(`That PDF has ${scans.length} scanned pages. Upload one week's sheet at a time.`);
      const read = await readPictures(
        scans.map((i) => pagePicture(pdf, i + 1)),
        onProgress
      );
      scans.forEach((i, k) => (pages[i] = read[k]));
    }
    return pages;
  } catch (err) {
    if ((err as Error).name === "PasswordException") throw new Error("That PDF is locked with a password. Save a copy without one.");
    if ((err as Error).name === "InvalidPDFException") throw new Error("That file isn't a PDF that can be read.");
    throw err;
  } finally {
    await task.destroy();
  }
}

/** The sheet in pages of characters and borders, from a PDF or from pictures. */
export function sheetFromPages(pages: PageContent[], layout: Layout): ImportResult {
  const table = readTable(pages, layout);
  if (!table) {
    throw new Error(
      "Couldn't find the table. It needs cell borders and a header row with columns such as Component, Task or Description, and Status."
    );
  }
  const { sections, rowCount } = buildSections(table.rows, layout);
  const warnings = pages.some((page) => page.scanned)
    ? ["This was read from a picture, so check every cell for wrong or missing letters before importing.", ...table.warnings]
    : table.warnings;
  return { sections: table.hadPriorities ? joinSameNames(sections) : sections, rowCount, weekOf: table.weekOf, warnings };
}

export async function importPdf(file: ArrayBuffer, layout: Layout, onProgress?: Progress): Promise<ImportResult> {
  const pages = await readPages(file, onProgress);
  if (!pages.some(hasText)) throw new Error("No text could be read from that PDF. If it is a scan, try a clearer one.");
  return sheetFromPages(pages, layout);
}
