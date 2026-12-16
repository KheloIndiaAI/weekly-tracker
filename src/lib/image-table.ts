// Finds the ruled table in a picture of a sheet: its border lines and cell colours, and a plain copy of the
// picture for reading the text from. With the words read from it, it makes a page like the ones a PDF gives, so
// the same table reader serves both. Everything here is arithmetic on pixels.
import type { Fill, Glyph, Line, PageContent } from "./pdf-table";

/** How wide a page is in the units the table reader works in, whatever the picture's size. */
const PAGE_WIDTH = 800;

/** How much darker than its surroundings a border line is. */
const CONTRAST = 24;
/** How far to each side a line is compared with, so it may be up to about this thick. */
const REACH = 5;

export interface Word {
  text: string;
  /** The box around the word, in pixels. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Where the word's line of text sits, and its height. */
  baseline: number;
  height: number;
}

export interface Analysis {
  across: Line[];
  down: Line[];
  fills: Fill[];
  /** The picture in grey with its borders and cell colours taken out, for reading the text from. */
  plain: Uint8ClampedArray;
}

export function grayscale(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  return gray;
}

/** How many degrees the picture is turned clockwise from level, found from the edges of its lines. */
export function estimateSkew(gray: Uint8Array, width: number, height: number): number {
  const points: number[] = [];
  const step = Math.max(2, Math.round(width / 900));
  for (let y = 1; y < height - 1; y++) {
    for (let x = 0; x < width; x += step) {
      if (gray[y * width + x] - gray[(y + 1) * width + x] > 40) points.push(x, y);
    }
  }
  if (points.length < 200) return 0;

  const margin = Math.ceil(width * 0.1);
  const counts = new Float64Array(height + margin * 2);
  // The right angle is the one that gathers the edges onto the fewest rows.
  const score = (degrees: number) => {
    counts.fill(0);
    const slope = Math.tan((degrees * Math.PI) / 180);
    for (let i = 0; i < points.length; i += 2) counts[Math.round(points[i + 1] - points[i] * slope) + margin]++;
    let sum = 0;
    for (const count of counts) sum += count * count;
    return sum;
  };
  const search = (from: number, to: number, by: number) => {
    let best = 0;
    let bestScore = score(0);
    for (let degrees = from; degrees <= to + 1e-9; degrees += by) {
      const value = score(degrees);
      if (value > bestScore) {
        best = degrees;
        bestScore = value;
      }
    }
    return best;
  };
  const rough = search(-4, 4, 0.25);
  return search(rough - 0.25, rough + 0.25, 0.05);
}

/** How far around a pixel is looked at to tell whether it lies in a dark fill: wider than bold lettering. */
const AROUND = 16;

/**
 * The grey picture with its dark fills turned light. A header filled dark, with white text, has borders lighter
 * than the fill; turned over, they are darker than their surroundings like every other border. Thin lines and
 * letters on light paper are never most of what is around them, so they stay as they are.
 */
function liftDarkFills(gray: Uint8Array, width: number, height: number, limit: number): Uint8Array {
  // How many dark pixels lie above and to the left of each corner, so any box can be counted at once.
  const across = width + 1;
  const sums = new Uint32Array(across * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      if (gray[y * width + x] < limit) row++;
      sums[(y + 1) * across + x + 1] = sums[y * across + x + 1] + row;
    }
  }
  const lifted = new Uint8Array(gray);
  for (let y = 0; y < height; y++) {
    const [top, bottom] = [Math.max(y - AROUND, 0), Math.min(y + AROUND + 1, height)];
    for (let x = 0; x < width; x++) {
      const [left, right] = [Math.max(x - AROUND, 0), Math.min(x + AROUND + 1, width)];
      const dark = sums[bottom * across + right] - sums[top * across + right] - sums[bottom * across + left] + sums[top * across + left];
      if (dark * 2 > (right - left) * (bottom - top)) lifted[y * width + x] = 255 - gray[y * width + x];
    }
  }
  return lifted;
}

/** A stretch of line pixels: in row `at` from `from` to `to`, or in column `at` when running down. */
interface Run {
  at: number;
  from: number;
  to: number;
}

function findRuns(gray: Uint8Array, width: number, height: number, down: boolean): Run[] {
  const [outer, inner] = down ? [width, height] : [height, width];
  const [outerStep, innerStep] = down ? [1, width] : [width, 1];
  // Longer than the strokes of the letters. Crossing borders leave small gaps in a line.
  const shortest = Math.round(width * (down ? 0.016 : 0.04));
  const gap = down ? 8 : 4;
  const runs: Run[] = [];
  for (let at = REACH; at < outer - REACH; at++) {
    let from = -1;
    let last = -1;
    const end = () => {
      if (from >= 0 && last - from >= shortest) runs.push({ at, from, to: last });
      from = -1;
    };
    for (let i = 0; i < inner; i++) {
      const p = at * outerStep + i * innerStep;
      const value = gray[p] + CONTRAST;
      if (gray[p - REACH * outerStep] > value && gray[p + REACH * outerStep] > value) {
        if (from >= 0 && i - last > gap) end();
        if (from < 0) from = i;
        last = i;
      }
    }
    end();
  }
  return runs;
}

/** Joins the runs of neighbouring rows into lines, each at the middle of its thickness. */
function joinRuns(runs: Run[]): Line[] {
  interface Part {
    lastAt: number;
    lastFrom: number;
    lastTo: number;
    from: number;
    to: number;
    weighted: number;
    length: number;
  }
  const done: Part[] = [];
  let open: Part[] = [];
  for (const run of runs) {
    const still: Part[] = [];
    for (const part of open) (part.lastAt >= run.at - 2 ? still : done).push(part);
    open = still;
    const length = run.to - run.from + 1;
    const part = open.find((p) => run.from <= p.lastTo + 3 && run.to >= p.lastFrom - 3);
    if (!part) {
      open.push({ lastAt: run.at, lastFrom: run.from, lastTo: run.to, from: run.from, to: run.to, weighted: run.at * length, length });
      continue;
    }
    part.lastAt = run.at;
    part.lastFrom = run.from;
    part.lastTo = run.to;
    part.from = Math.min(part.from, run.from);
    part.to = Math.max(part.to, run.to);
    part.weighted += run.at * length;
    part.length += length;
  }
  return [...done, ...open].map((p) => ({ at: p.weighted / p.length, from: p.from, to: p.to }));
}

/** The distinct places where lines run, from the first edge of the picture to the last. */
function edges(lines: Line[], size: number): number[] {
  const places = [0];
  for (const at of lines.map((line) => Math.round(line.at)).sort((a, b) => a - b)) {
    if (at - places[places.length - 1] > 6) places.push(at);
  }
  if (size - places[places.length - 1] > 6) places.push(size);
  else places[places.length - 1] = size;
  return places;
}

const percentile = (values: number[], share: number) => values.sort((a, b) => a - b)[Math.floor((values.length - 1) * share)] ?? 255;

export function analysePicture(rgba: Uint8ClampedArray, width: number, height: number): Analysis {
  const gray = grayscale(rgba, width, height);
  // Darker than this is a dark fill, judged against how light the picture is as a whole.
  const sample: number[] = [];
  for (let p = 0; p < gray.length; p += 97) sample.push(gray[p]);
  const limit = Math.max(percentile(sample, 0.85), 100) * 0.55;
  const lines = liftDarkFills(gray, width, height, limit);
  const runsAcross = findRuns(lines, width, height, false);
  const runsDown = findRuns(lines, width, height, true);
  const across = joinRuns(runsAcross);
  const down = joinRuns(runsDown);

  // The colour of the bare paper, which in a photo is rarely quite white.
  const paper = [0, 1, 2].map((channel) => {
    const values: number[] = [];
    for (let p = channel; p < rgba.length; p += 4 * 97) values.push(rgba[p]);
    return Math.max(percentile(values, 0.85), 100);
  });

  const plain = new Uint8ClampedArray(gray.length);
  const fills: Fill[] = [];
  const xs = edges(down, width);
  const ys = edges(across, height);
  for (let j = 0; j + 1 < ys.length; j++) {
    for (let i = 0; i + 1 < xs.length; i++) {
      const [x0, x1, y0, y1] = [xs[i], xs[i + 1], ys[j], ys[j + 1]];
      const samples: number[][] = [[], [], [], []];
      const step = Math.max(1, Math.floor(Math.min(x1 - x0, y1 - y0) / 12));
      for (let y = y0 + 3; y < y1 - 3; y += step) {
        for (let x = x0 + 3; x < x1 - 3; x += step * 2) {
          const p = y * width + x;
          samples[0].push(rgba[p * 4]);
          samples[1].push(rgba[p * 4 + 1]);
          samples[2].push(rgba[p * 4 + 2]);
          samples[3].push(gray[p]);
        }
      }
      // The middle value is the cell's background: its text covers the smaller part.
      const [r, g, b, level] = samples.map((values) => percentile(values, 0.5));
      const dark = level < limit;
      for (let y = y0; y < y1; y++) {
        for (let p = y * width + x0; p < y * width + x1; p++) {
          // Every cell comes out as black on white, whatever its colour and however the light falls on it.
          plain[p] = dark ? 255 - ((gray[p] - level) * 255) / Math.max(255 - level, 1) : (gray[p] * 255) / Math.max(level, 1);
        }
      }
      const colour = [r, g, b].map((value, channel) => Math.min(255, Math.round((value * 255) / paper[channel])));
      const inTable = i > 0 && j > 0 && x1 < width && y1 < height && samples[0].length > 0;
      // Greys are left out: in a photo they are mostly shadow.
      if (inTable && Math.max(...colour) - Math.min(...colour) >= 30) {
        fills.push({ x0, y0, x1, y1, hex: colour.map((value) => value.toString(16).padStart(2, "0")).join("") });
      }
    }
  }

  // Borders would be read as letters, so they are painted out.
  for (const [runs, isDown] of [
    [runsAcross, false],
    [runsDown, true],
  ] as const) {
    for (const run of runs) {
      for (let offset = -2; offset <= 2; offset++) {
        const at = run.at + offset;
        for (let i = run.from; i <= run.to; i++) plain[isDown ? i * width + at : at * width + i] = 255;
      }
    }
  }
  return { across, down, fills, plain };
}

// Marks the reader makes out of leftover border, or of a list's bullet.
const NOISE = /^[|[\]{}_\-–—=~.,·'`´‘’“”"^]+$/;
const BULLET = /^[e*«»©¢°●•▪]$/;

/** The page the table reader expects, from the lines found and the words read. */
export function toPage(analysis: Analysis, words: Word[], width: number, pageWidth = PAGE_WIDTH): PageContent {
  const scale = pageWidth / width;
  const line = ({ at, from, to }: Line): Line => ({ at: at * scale, from: from * scale, to: to * scale });
  const glyphs: Glyph[] = [];
  const sorted = [...words].sort((a, b) => a.baseline - b.baseline || a.x0 - b.x0);
  sorted.forEach((word, index) => {
    let text = word.text.trim();
    if (!text || NOISE.test(text)) return;
    const next = sorted[index + 1];
    // A lone mark before a capital, on the same line, was a bullet.
    if (BULLET.test(text) && next && Math.abs(next.baseline - word.baseline) < word.height / 2 && /^\p{Lu}/u.test(next.text)) text = "•";
    const [x0, x1] = [word.x0 * scale, word.x1 * scale];
    const glyph = {
      y: word.baseline * scale,
      size: word.height * scale,
      bold: false,
      color: "000000",
      cx: (x0 + x1) / 2,
      cy: ((word.y0 + word.y1) / 2) * scale,
    };
    glyphs.push({ ...glyph, ch: text, x: x0, w: x1 - x0 });
    glyphs.push({ ...glyph, ch: " ", x: x1, w: 0 });
  });
  return {
    glyphs,
    across: analysis.across.map(line),
    down: analysis.down.map(line),
    fills: analysis.fills.map((f) => ({ x0: f.x0 * scale, y0: f.y0 * scale, x1: f.x1 * scale, y1: f.y1 * scale, hex: f.hex })),
  };
}
