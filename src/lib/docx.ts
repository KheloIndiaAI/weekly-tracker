// Reads a Word document (.docx) into its paragraphs and tables, on this device. Used to import a sheet and to show
// an attached document.
import { SaxesParser } from "saxes";

export interface DocRun {
  text: string;
  bold: boolean;
  /** Six-digit hex, or null for the usual colour. */
  color: string | null;
}

export interface DocParagraph {
  kind: "paragraph";
  runs: DocRun[];
  /** The bullet or number of a list item, with its space. */
  marker: string;
}

export interface DocCell {
  paragraphs: DocParagraph[];
  /** The first grid column the cell covers, and how many. */
  start: number;
  span: number;
  /** Shading as six-digit hex. */
  fill: string | null;
  /** The top of a cell merged downwards, or a continuation of the one above. */
  merge: "start" | "continue" | null;
}

export interface DocTable {
  kind: "table";
  columns: number;
  rows: DocCell[][];
}

export type DocBlock = DocParagraph | DocTable;

export interface Docx {
  blocks: DocBlock[];
  /** Pictures placed in the document, such as scanned pages. */
  pictures: { name: string; bytes: Uint8Array }[];
}

export const paragraphText = (paragraph: DocParagraph): string => paragraph.marker + paragraph.runs.map((run) => run.text).join("");

// ---------- XML ----------

interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: "", attrs: {}, children: [], text: "" };
  const open = [root];
  const parser = new SaxesParser();
  parser.on("opentag", (tag) => {
    const node: XmlNode = { name: tag.name, attrs: tag.attributes as Record<string, string>, children: [], text: "" };
    open[open.length - 1].children.push(node);
    open.push(node);
  });
  parser.on("text", (text) => {
    open[open.length - 1].text += text;
  });
  parser.on("closetag", () => {
    open.pop();
  });
  parser.write(xml).close();
  return root;
}

const child = (node: XmlNode | undefined, name: string) => node?.children.find((c) => c.name === name);
const childrenOf = (node: XmlNode | undefined, name: string) => node?.children.filter((c) => c.name === name) ?? [];
const valueOf = (node: XmlNode | undefined) => node?.attrs["w:val"];

/** Looks through the wrappers Word puts around content, such as content controls and tracked insertions. */
function unwrap(nodes: XmlNode[]): XmlNode[] {
  const wrappers = new Set(["w:sdt", "w:sdtContent", "w:customXml", "w:smartTag", "w:hyperlink", "w:ins", "w:moveTo", "w:fldSimple"]);
  return nodes.flatMap((node) => (wrappers.has(node.name) ? unwrap(node.children) : [node]));
}

// ---------- Lists ----------

/** Gives each list paragraph its bullet or its number, counting down the document as Word does. */
function listMarkers(numbering: XmlNode | undefined) {
  const formats = new Map<string, Map<string, string>>();
  const lists = new Map<string, string>();
  const root = child(numbering, "w:numbering");
  for (const abstract of childrenOf(root, "w:abstractNum")) {
    const levels = new Map(childrenOf(abstract, "w:lvl").map((level) => [level.attrs["w:ilvl"], valueOf(child(level, "w:numFmt")) ?? "bullet"]));
    formats.set(abstract.attrs["w:abstractNumId"], levels);
  }
  for (const num of childrenOf(root, "w:num")) lists.set(num.attrs["w:numId"], valueOf(child(num, "w:abstractNumId")) ?? "");

  const counts = new Map<string, number>();
  return (properties: XmlNode | undefined): string => {
    const list = child(properties, "w:numPr");
    const id = valueOf(child(list, "w:numId"));
    if (!id || id === "0") return "";
    const level = valueOf(child(list, "w:ilvl")) ?? "0";
    const format = formats.get(lists.get(id) ?? "")?.get(level) ?? "bullet";
    const key = `${id}:${level}`;
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    if (format === "decimal") return `${count}. `;
    if (format === "lowerLetter") return `${String.fromCharCode(96 + ((count - 1) % 26) + 1)}) `;
    if (format === "upperLetter") return `${String.fromCharCode(64 + ((count - 1) % 26) + 1)}) `;
    return format === "none" ? "" : "• ";
  };
}

// ---------- Body ----------

const isOn = (node: XmlNode | undefined) => Boolean(node) && !["0", "false", "off"].includes(valueOf(node) ?? "");

const hexOf = (value: string | undefined) => (value && /^[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null);

function readRun(run: XmlNode): DocRun {
  const properties = child(run, "w:rPr");
  let text = "";
  for (const part of run.children) {
    if (part.name === "w:t") text += part.text;
    else if (part.name === "w:tab") text += " ";
    else if (part.name === "w:br" || part.name === "w:cr") text += "\n";
    else if (part.name === "w:noBreakHyphen") text += "-";
  }
  return { text, bold: isOn(child(properties, "w:b")), color: hexOf(valueOf(child(properties, "w:color"))) };
}

function readParagraph(node: XmlNode, marker: (properties: XmlNode | undefined) => string): DocParagraph {
  const runs = unwrap(node.children)
    .filter((part) => part.name === "w:r")
    .map(readRun)
    .filter((run) => run.text);
  const bullet = marker(child(node, "w:pPr"));
  return { kind: "paragraph", runs, marker: runs.length ? bullet : "" };
}

function readTable(node: XmlNode, marker: (properties: XmlNode | undefined) => string): DocTable {
  let columns = childrenOf(child(node, "w:tblGrid"), "w:gridCol").length;
  const rows = unwrap(node.children)
    .filter((row) => row.name === "w:tr")
    .map((row) => {
      let start = Number(valueOf(child(child(row, "w:trPr"), "w:gridBefore")) ?? 0);
      const cells = unwrap(row.children)
        .filter((cell) => cell.name === "w:tc")
        .map((cell): DocCell => {
          const properties = child(cell, "w:tcPr");
          const span = Number(valueOf(child(properties, "w:gridSpan")) ?? 1) || 1;
          const merge = child(properties, "w:vMerge");
          // A table inside a cell is read as more paragraphs of that cell.
          const paragraphs = unwrap(cell.children).flatMap((part): DocParagraph[] => {
            if (part.name === "w:p") return [readParagraph(part, marker)];
            if (part.name !== "w:tbl") return [];
            return readTable(part, marker).rows.flatMap((inner) => inner.flatMap((c) => c.paragraphs));
          });
          const read: DocCell = {
            paragraphs,
            start,
            span,
            fill: hexOf(child(properties, "w:shd")?.attrs["w:fill"]),
            merge: merge ? (valueOf(merge) === "restart" ? "start" : "continue") : null,
          };
          start += span;
          return read;
        });
      columns = Math.max(columns, start);
      return cells;
    });
  return { kind: "table", columns, rows };
}

const MAX_XML = 40 * 1024 * 1024;

export async function readDocx(file: ArrayBuffer): Promise<Docx> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(file).catch(() => null);
  const main = zip?.file("word/document.xml");
  if (!zip || !main) throw new Error("That file isn't a Word document that can be read. Save it as .docx.");
  const xml = await main.async("string");
  if (xml.length > MAX_XML) throw new Error("That Word document is too large to read.");

  const numbering = zip.file("word/numbering.xml");
  const marker = listMarkers(numbering ? parseXml(await numbering.async("string")) : undefined);
  const body = child(child(parseXml(xml), "w:document"), "w:body");
  const blocks = unwrap(body?.children ?? []).flatMap((node): DocBlock[] => {
    if (node.name === "w:p") return [readParagraph(node, marker)];
    if (node.name === "w:tbl") return [readTable(node, marker)];
    return [];
  });

  const pictures = await Promise.all(
    zip
      .file(/^word\/media\/.*\.(png|jpe?g|bmp|gif|webp)$/i)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      .map(async (entry) => ({ name: entry.name, bytes: await entry.async("uint8array") }))
  );
  return { blocks, pictures };
}
