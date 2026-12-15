// The slide deck as a PowerPoint file. Written directly, as the zip of XML parts that a .pptx is, so that the file
// matches the slides on screen and needs no other library.

import { toRuns, stripBold } from "./richtext";
import { isDone, BASE_SIZE, type FillCell, type Highlight, type Row, type SheetFont } from "./sheet";
import { COMMENT_LABEL, fitSize, SLIDE_COLUMNS, SLIDE_LAYOUT, type Box, type Slide } from "./slides";
import type { Layout } from "./users";

export interface PptxSlide extends Slide {
  priority: boolean;
  comment: { text: string; resolvedBy: string | null };
  /** The names of the files attached to each cell. The files themselves stay on the sheet. */
  files?: Partial<Record<FillCell, string[]>>;
}

/** A 16:9 slide, in PowerPoint's own units (EMU) and in points. */
const WIDTH = 12_192_000;
const HEIGHT = 6_858_000;
const POINTS = { width: 960, height: 540 };

const INK = "171923";
const MUTED = "565D73";
const BLUE = "185FA5";
const WHITE = "FFFFFF";
const GRID = "A6A9B3";
/** The sheet's header row, in each layout. */
const HEAD_FILL: Record<Layout, string> = { tracker: "595959", activity: "747474" };
/** The groups' colours, "tone-1" onwards, as in styles.css. */
const TONES = ["2FAE7D", "4B8DF5", "9A70EE", "E0699A", "E08C34", "1CA7BA"];
const WARN = "9A4B06";
const GOOD = "15703A";

/** The screen's light fills and lettering, without the "#". */
const FILLS: Record<Exclude<Highlight, "none">, string> = {
  green: "E2EFDA",
  yellow: "FFF4CC",
  orange: "FCE4D6",
  red: "F8DADA",
  blue: "DDEBF7",
  purple: "ECE2F7",
  grey: "EDEDED",
};

/** XML keeps out most control characters, and reads these five as markup. */
const escape = (text: string) =>
  text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B-\u001F]/g, "")
    .replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);

/** `part` of the first colour in the second, as CSS `color-mix` does it. */
const mix = (first: string, second: string, part: number) =>
  [0, 2, 4]
    .map((at) => Math.round(parseInt(first.slice(at, at + 2), 16) * part + parseInt(second.slice(at, at + 2), 16) * (1 - part)))
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();

interface Look {
  size: number;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  font?: SheetFont;
}

interface Part {
  text: string;
  look: Look;
}

const properties = (tag: string, { size, color = INK, bold, italic, underline, font }: Look) =>
  `<a:${tag} lang="en-IN" sz="${Math.round(size * 100)}" b="${bold ? 1 : 0}" i="${italic ? 1 : 0}"${underline ? ' u="sng"' : ""} dirty="0">` +
  `<a:solidFill><a:srgbClr val="${color.replace("#", "").toUpperCase()}"/></a:solidFill>${font ? `<a:latin typeface="${escape(font)}"/>` : ""}</a:${tag}>`;

/** One paragraph for each line, a line being able to change its lettering part way. */
function paragraphs(parts: Part[], align: "l" | "ctr" | "r" = "l"): string {
  const lines: Part[][] = [[]];
  for (const part of parts) {
    part.text.split("\n").forEach((text, i) => {
      if (i > 0) lines.push([]);
      if (text) lines[lines.length - 1].push({ text, look: part.look });
    });
  }
  const last = parts.at(-1)?.look ?? { size: 12 };
  return lines
    .map((line) => {
      const runs = line.map((p) => `<a:r>${properties("rPr", p.look)}<a:t>${escape(p.text)}</a:t></a:r>`).join("");
      return `<a:p><a:pPr algn="${align}"/>${runs}${properties("endParaRPr", line.at(-1)?.look ?? last)}</a:p>`;
    })
    .join("");
}

/** Text written **like this** is bold. */
const rich = (text: string, look: Look): Part[] => toRuns(text).map((run) => ({ text: run.text, look: { ...look, bold: look.bold || run.bold } }));

interface Shape {
  name: string;
  box: Box;
  body?: string;
  fill?: string;
  /** The colour of the line round it. */
  border?: string;
  anchor?: "t" | "ctr";
  /** Room inside the edges, in points. */
  inset?: number;
  /** Marks the slide's title, so PowerPoint lists the slide by it. */
  title?: boolean;
}

function shape(id: number, { name, box, body, fill, border, anchor = "t", inset = 0, title }: Shape): string {
  const x = (percent: number) => Math.round((percent / 100) * WIDTH);
  const y = (percent: number) => Math.round((percent / 100) * HEIGHT);
  const pad = Math.round(inset * 12_700);
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${escape(name)}"/><p:cNvSpPr/><p:nvPr>${title ? '<p:ph type="title"/>' : ""}</p:nvPr></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="${x(box.x)}" y="${y(box.y)}"/><a:ext cx="${x(box.w)}" cy="${y(box.h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
    `${fill ? `<a:solidFill><a:srgbClr val="${fill}"/></a:solidFill>` : "<a:noFill/>"}` +
    `${border ? `<a:ln w="19050"><a:solidFill><a:srgbClr val="${border}"/></a:solidFill></a:ln>` : "<a:ln><a:noFill/></a:ln>"}</p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square" lIns="${pad}" rIns="${pad}" tIns="${pad}" bIns="${pad}" anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>` +
    `${body || "<a:p/>"}</p:txBody></p:sp>`
  );
}

/** A row's cell as the sheet letters it, sized to stay inside its box. */
function cellShape(name: string, row: Row, cell: FillCell, box: Box, base: number, inset: number, extra: Partial<Shape> = {}, before: Part[] = [], files: string[] = []): Shape {
  const format = row.formats?.[cell] ?? {};
  const style = cell === "task" ? row.text : "normal";
  const look: Look = {
    size: base * ((format.size ?? BASE_SIZE) / BASE_SIZE),
    bold: format.bold || style !== "normal",
    italic: format.italic,
    underline: format.underline,
    color: format.color ?? (style === "red" ? "C00000" : style === "blue" ? "1F4E79" : INK),
    font: format.font,
  };
  const text = row[cell];
  const attached = files.length ? `\nFiles: ${files.join(", ")}` : "";
  look.size = fitSize(stripBold(text) + attached, (box.w / 100) * POINTS.width - inset * 2, (box.h / 100) * POINTS.height - inset * 2, look.size);
  // A row's colour fills its boxes; the line naming the sub component keeps only a fill of its own.
  const fill = row.fills[cell] ?? (cell === "component" ? "none" : row.highlight);
  const align = format.align === "center" ? "ctr" : format.align === "right" ? "r" : "l";
  return { name, box, inset, fill: fill === "none" ? undefined : FILLS[fill], body: paragraphs([...before, ...rich(text, look), ...(attached ? [{ text: attached, look: { size: 12, color: MUTED } }] : [])], align), ...extra };
}

function slideXml({ title, row, priority, comment, tone, files = {} }: PptxSlide, footer: string, number: number, total: number, layout: Layout): string {
  const edge = TONES[Number(tone?.replace("tone-", "")) - 1] ?? BLUE;
  const marks: Part[] = [
    ...(priority ? [{ text: "★ Priority   ", look: { size: 17, bold: true, color: WARN } }] : []),
    ...(isDone(row) ? [{ text: "✓ Done", look: { size: 17, bold: true, color: GOOD } }] : []),
  ];
  const note: Part[] = [
    { text: `${COMMENT_LABEL}:  `, look: { size: 17, bold: true, color: mix(edge, INK, 0.45) } },
    ...(comment.text ? [{ text: comment.text, look: { size: 17 } }] : []),
    ...(comment.resolvedBy ? [{ text: `  ✓ Resolved by ${comment.resolvedBy}`, look: { size: 13, color: GOOD } }] : []),
  ];
  const sub = { ...SLIDE_LAYOUT.sub };
  // Columns with no box of their own have their files named at the foot.
  const others = ([["component", "Component"], ["responsibility", "Officer"]] as const)
    .flatMap(([cell, name]) => (files[cell]?.length ? [`${name} files: ${files[cell].join(", ")}`] : []));
  const shapes: Shape[] = [
    { name: "Stripe", box: { x: 0, y: 0, w: 100, h: 1.3 }, fill: edge },
    { name: "Heading", box: SLIDE_LAYOUT.title, title: true, anchor: "ctr", fill: mix(edge, WHITE, 0.24), body: paragraphs([{ text: title, look: { size: fitSize(title, POINTS.width - 40, (SLIDE_LAYOUT.title.h / 100) * POINTS.height, 31, 14), bold: true, color: mix(edge, INK, 0.4) } }], "ctr") },
    { name: "Heading rule", box: { x: 0, y: SLIDE_LAYOUT.title.y + SLIDE_LAYOUT.title.h, w: 100, h: 0.4 }, fill: edge },
    cellShape("Sub component", row, "component", sub, 21, 0, {}, [{ text: "⇒  ", look: { size: 21 } }]),
    { name: "Marks", box: SLIDE_LAYOUT.marks, body: paragraphs(marks.length ? marks : [{ text: "", look: { size: 17 } }], "r") },
    ...SLIDE_COLUMNS.flatMap((column) => [
      { name: `${column.label} heading`, box: column.heading, anchor: "ctr" as const, inset: 6, fill: HEAD_FILL[layout], body: paragraphs([{ text: column.label, look: { size: 16, bold: true, color: WHITE } }]) },
      cellShape(column.label, row, column.cell, column.box, 18, 12, { border: GRID }, [], files[column.cell]),
      { name: `${column.label} rule`, box: { ...column.box, y: column.box.y + column.box.h - 0.6, h: 0.6 }, fill: edge },
    ]),
    { name: "Comment", box: SLIDE_LAYOUT.comment, border: GRID, inset: 10, body: paragraphs(note) },
    { name: "Comment bar", box: { ...SLIDE_LAYOUT.comment, w: 0.6 }, fill: edge },
    { name: "Footer", box: SLIDE_LAYOUT.footer, body: paragraphs([{ text: [footer, ...others].join("   ·   "), look: { size: 12, color: MUTED } }]) },
    { name: "Number", box: SLIDE_LAYOUT.number, body: paragraphs([{ text: `${number} / ${total}`, look: { size: 12, color: MUTED } }], "r") },
  ];
  return `${HEAD}<p:sld ${NS}><p:cSld><p:spTree>${TREE}${shapes.map((s, i) => shape(i + 2, s)).join("")}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

// ---------- The parts every presentation needs ----------

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const TREE = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const TYPE = "application/vnd.openxmlformats-officedocument";

const relations = (list: [type: string, target: string][]) =>
  `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `${list.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${target}"/>`).join("")}</Relationships>`;

function theme(): string {
  const colour = (name: string, value: string) => `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`;
  const colours = [
    ["dk1", "000000"], ["lt1", "FFFFFF"], ["dk2", INK], ["lt2", "EEEEEE"], ["accent1", BLUE], ["accent2", "E08C34"],
    ["accent3", "2FAE7D"], ["accent4", "9A70EE"], ["accent5", "E0699A"], ["accent6", "4B8DF5"], ["hlink", "0563C1"], ["folHlink", "954F72"],
  ];
  const font = '<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>';
  const solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const line = `<a:ln w="9525">${solid}</a:ln>`;
  const effect = "<a:effectStyle><a:effectLst/></a:effectStyle>";
  return (
    `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Sheet"><a:themeElements>` +
    `<a:clrScheme name="Sheet">${colours.map(([name, value]) => colour(name, value)).join("")}</a:clrScheme>` +
    `<a:fontScheme name="Sheet"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme>` +
    `<a:fmtScheme name="Sheet"><a:fillStyleLst>${solid.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line.repeat(3)}</a:lnStyleLst>` +
    `<a:effectStyleLst>${effect.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${solid.repeat(3)}</a:bgFillStyleLst></a:fmtScheme>` +
    "</a:themeElements></a:theme>"
  );
}

export async function buildPptx(deck: PptxSlide[], footer: string, layout: Layout = "tracker"): Promise<Blob> {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  const numbers = deck.map((_, i) => i + 1);
  const override = (part: string, type: string) => `<Override PartName="/ppt/${part}" ContentType="${TYPE}.${type}+xml"/>`;

  zip.file(
    "[Content_Types].xml",
    `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      override("presentation.xml", "presentationml.presentation.main") +
      override("slideMasters/slideMaster1.xml", "presentationml.slideMaster") +
      override("slideLayouts/slideLayout1.xml", "presentationml.slideLayout") +
      override("theme/theme1.xml", "theme") +
      numbers.map((n) => override(`slides/slide${n}.xml`, "presentationml.slide")).join("") +
      "</Types>"
  );
  zip.file("_rels/.rels", relations([["officeDocument", "ppt/presentation.xml"]]));
  zip.file(
    "ppt/presentation.xml",
    `${HEAD}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>` +
      `<p:sldIdLst>${numbers.map((n) => `<p:sldId id="${255 + n}" r:id="rId${n + 2}"/>`).join("")}</p:sldIdLst>` +
      `<p:sldSz cx="${WIDTH}" cy="${HEIGHT}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`
  );
  zip.file(
    "ppt/_rels/presentation.xml.rels",
    relations([["slideMaster", "slideMasters/slideMaster1.xml"], ["theme", "theme/theme1.xml"], ...numbers.map((n): [string, string] => ["slide", `slides/slide${n}.xml`])])
  );
  zip.file(
    "ppt/slideMasters/slideMaster1.xml",
    `${HEAD}<p:sldMaster ${NS}><p:cSld><p:spTree>${TREE}</p:spTree></p:cSld>` +
      '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
      '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>'
  );
  zip.file("ppt/slideMasters/_rels/slideMaster1.xml.rels", relations([["slideLayout", "../slideLayouts/slideLayout1.xml"], ["theme", "../theme/theme1.xml"]]));
  zip.file("ppt/slideLayouts/slideLayout1.xml", `${HEAD}<p:sldLayout ${NS} type="blank"><p:cSld name="Blank"><p:spTree>${TREE}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`);
  zip.file("ppt/slideLayouts/_rels/slideLayout1.xml.rels", relations([["slideMaster", "../slideMasters/slideMaster1.xml"]]));
  zip.file("ppt/theme/theme1.xml", theme());
  deck.forEach((slide, i) => {
    zip.file(`ppt/slides/slide${i + 1}.xml`, slideXml(slide, footer, i + 1, deck.length, layout));
    zip.file(`ppt/slides/_rels/slide${i + 1}.xml.rels`, relations([["slideLayout", "../slideLayouts/slideLayout1.xml"]]));
  });

  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return new Blob([bytes as BlobPart], { type: `${TYPE}.presentationml.presentation` });
}
