import { weekRange } from "./dates";
import { exportFileName, HIGHLIGHT_FILL } from "./excel";
import { BASE_SIZE, LAYOUT_COLUMNS, type ColumnKey, type FillCell, type Row, type TextStyle, type Week } from "./sheet";
import { PMUS } from "./users";

// The PDF library is large, so it loads only when someone downloads a PDF.

/**
 * A PDF made here has true A4 landscape pages, whatever the browser or printer. Printing to PDF leaves the page shape
 * to the browser and its printer: Safari ignores the sheet's landscape setting, and "Microsoft Print to PDF" turns a
 * landscape sheet into a sideways portrait page.
 */

const TEXT_COLOR: Partial<Record<TextStyle, string>> = { red: "C00000", blue: "1F4E79" };
const GRID: RGB = [127, 127, 127];

type RGB = [number, number, number];
interface Cell {
  content: string;
  colSpan?: number;
  styles: Record<string, unknown>;
}

const rgb = (hex: string): RGB => {
  const value = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16)) as RGB;
};

/** The PDF's built-in fonts hold Latin text only, so other letters and symbols are swapped for look-alikes. */
const WIN_ANSI_EXTRAS = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");
const LOOK_ALIKES: Record<string, string> = { "₹": "Rs. ", "→": "->", "←": "<-", "‑": "-", "−": "-", "✓": "", "✔": "" };

export function pdfText(value: string): string {
  return Array.from(value.replace(/\*\*/g, "").replace(/[   ]/g, " "))
    .map((char) => {
      if (char === "\n" || char === "\t") return char;
      if (LOOK_ALIKES[char] !== undefined) return LOOK_ALIKES[char];
      const code = char.codePointAt(0)!;
      return code < 32 ? "" : code <= 0xff || WIN_ANSI_EXTRAS.has(char) ? char : "?";
    })
    .join("");
}

export function pdfFileName(week: Pick<Week, "pmu" | "weekOf">): string {
  return exportFileName(week).replace(/\.xlsx$/, ".pdf");
}

const fontFamily = (name: string | undefined) => (name === "Times New Roman" || name === "Cambria" ? "times" : "helvetica");

export async function exportPdf(week: Week, officer?: string): Promise<Blob> {
  const [{ jsPDF }, autoTableModule] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const autoTable = autoTableModule.default;
  const pmu = PMUS[week.pmu];
  const tracker = pmu.layout === "tracker";
  const columns = LAYOUT_COLUMNS[pmu.layout];
  const range = weekRange(week.weekOf);
  const baseSize = tracker ? 8 : 8.5;

  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  doc.setProperties({ title: `${pmu.name} - ${range}`, creator: "Activity Tracker" });
  const margin = 10;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  doc.setFont("helvetica", "bold").setFontSize(13);
  const title = `${pmu.name} ${tracker ? "Activity Tracker" : "Priority Activity List"} (${range})${officer ? ` - ${officer}` : ""}`;
  doc.text(pdfText(title), pageWidth / 2, margin + 5, { align: "center" });

  const across = pageWidth - margin * 2;
  const excelTotal = columns.reduce((sum, c) => sum + c.excel, 0);
  const columnStyles = Object.fromEntries(columns.map((c, i) => [i, { cellWidth: (c.excel / excelTotal) * across }]));

  const body: Cell[][] = [];
  let serial = 1;
  for (const section of week.sections) {
    if (section.rows.length === 0) continue;
    body.push([
      {
        content: pdfText(section.component),
        colSpan: columns.length,
        styles: { halign: "center", valign: "middle", fontStyle: "bold", fontSize: baseSize + 1.5, fillColor: rgb("D0D0D0") },
      },
    ]);
    for (const row of section.rows) body.push(rowCells(row, serial++, tracker, baseSize, columns.map((c) => c.key)));
  }

  autoTable(doc, {
    head: [
      columns.map((c) => ({
        content: pdfText(c.header),
        styles: { halign: "center", valign: "middle", fontStyle: "bold", fillColor: rgb(tracker ? "595959" : "747474"), textColor: 255 },
      })),
    ],
    body,
    startY: margin + 9,
    margin: { top: margin, left: margin, right: margin, bottom: margin + 4 },
    theme: "grid",
    styles: {
      font: "helvetica",
      fontSize: baseSize,
      cellPadding: 1.6,
      lineColor: GRID,
      lineWidth: 0.2,
      textColor: 0,
      overflow: "linebreak",
      valign: tracker ? "middle" : "top",
    },
    columnStyles,
    showHead: "everyPage",
    rowPageBreak: "avoid",
  });

  // Every page says which sheet it is from, and how far along the sheet is.
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(90);
    doc.text(pdfText(`${pmu.name} · ${range}`), margin, pageHeight - 5);
    doc.text(`${page} / ${pages}`, pageWidth - margin, pageHeight - 5, { align: "right" });
  }
  return doc.output("blob");
}

function rowCells(row: Row, serial: number, tracker: boolean, baseSize: number, keys: ColumnKey[]): Cell[] {
  const color = TEXT_COLOR[row.text];
  return keys.map((key) => {
    if (key === "sno") return { content: String(serial), styles: { halign: "center" } };
    const format = row.formats?.[key as FillCell];
    const styled = key === "task" && row.text !== "normal";
    const bold = styled || (key === "component" && tracker) || Boolean(format?.bold);
    const styles: Record<string, unknown> = { fontStyle: bold ? (format?.italic ? "bolditalic" : "bold") : format?.italic ? "italic" : "normal" };
    if (format?.font) styles.font = fontFamily(format.font);
    // The screen's usual size becomes the page's usual size, and others keep their proportion.
    if (format?.size) styles.fontSize = Math.round(((format.size * baseSize) / BASE_SIZE) * 2) / 2;
    const textColor = format?.color ?? (styled && color ? `#${color}` : null);
    if (textColor) styles.textColor = rgb(textColor);
    if (format?.align) styles.halign = format.align;
    const fill = row.fills[key as FillCell] ?? (row.highlight !== "none" ? row.highlight : null);
    if (fill && fill !== "none") styles.fillColor = rgb(HIGHLIGHT_FILL[fill]);
    return { content: pdfText(String(row[key] ?? "")), styles };
  });
}
