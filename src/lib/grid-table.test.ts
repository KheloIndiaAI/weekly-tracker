import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { importCsv, importDocx } from "./grid-table";
import type { ImportResult } from "./import-rows";

const run = (text: string, properties = "") => `<w:r><w:rPr>${properties}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;
const paragraph = (text: string, properties = "") => `<w:p>${run(text, properties)}</w:p>`;
const cell = (content: string, properties = "") => `<w:tc><w:tcPr>${properties}</w:tcPr>${content || "<w:p/>"}</w:tc>`;
const row = (...cells: string[]) => `<w:tr>${cells.join("")}</w:tr>`;
const table = (...rows: string[]) => `<w:tbl><w:tblGrid>${"<w:gridCol/>".repeat(5)}</w:tblGrid>${rows.join("")}</w:tbl>`;

async function docx(body: string, media: Record<string, Uint8Array> = {}): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`);
  for (const [name, bytes] of Object.entries(media)) zip.file(`word/media/${name}`, bytes);
  return zip.generateAsync({ type: "arraybuffer" });
}

const header = row(...["S.No", "Component", "Task", "Status", "Next Steps"].map((title) => cell(paragraph(title, "<w:b/>"))));

describe("importDocx", () => {
  it("reads groups, merged cells, colours, bold words and the date from a table", async () => {
    const file = await docx(
      paragraph("Weekly tracker as on 07 December 2026") +
        table(
          header,
          row(cell(paragraph("Talent Search"), '<w:gridSpan w:val="5"/>')),
          row(
            cell(paragraph("1")),
            cell(paragraph("Portal"), '<w:vMerge w:val="restart"/>'),
            cell(`<w:p>${run("Send the ")}${run("letter", "<w:b/>")}</w:p>`),
            cell(paragraph("Sent"), '<w:shd w:fill="FFFF00"/>'),
            cell(paragraph("Follow up") + paragraph("Report back"))
          ),
          row(cell(paragraph("2")), cell("", "<w:vMerge/>"), cell(paragraph("Review"), ""), cell(""), cell(""))
        )
    );
    const result = (await importDocx(file, "tracker")) as ImportResult;

    expect(result.weekOf).toBe("2026-12-07");
    expect(result.sections.map((s) => s.component)).toEqual(["Talent Search"]);
    const [first, second] = result.sections[0].rows;
    expect(first).toMatchObject({ component: "Portal", task: "Send the **letter**", status: "Sent", nextSteps: "Follow up\nReport back" });
    expect(first.fills).toEqual({ status: "yellow" });
    expect(second).toMatchObject({ component: "Portal", task: "Review", status: "" });
  });

  it("hands back the pictures of a document that holds only scans", async () => {
    const result = await importDocx(await docx(paragraph(""), { "image1.png": new Uint8Array([1, 2, 3]) }), "tracker");
    expect(result).toMatchObject({ pictures: [{ name: "word/media/image1.png" }] });
  });

  it("says so when there is no table", async () => {
    await expect(importDocx(await docx(paragraph("Just a note")), "tracker")).rejects.toThrow("Couldn't find the table");
  });
});

describe("CSV", () => {
  it("keeps separators, quotes and line breaks inside quoted fields", () => {
    expect(parseCsv('a,b\r\n"one, two","say ""yes""\nthen go"\r\n')).toEqual([
      ["a", "b"],
      ["one, two", 'say "yes"\nthen go'],
    ]);
  });

  it("reads a sheet from a CSV file", () => {
    const file = new TextEncoder().encode("Component;Task;Status\nPortal;Send letter;Done\n;Review;Open\n");
    const result = importCsv(file.buffer as ArrayBuffer, "activity");
    expect(result.rowCount).toBe(2);
    expect(result.sections[0].rows[0]).toMatchObject({ component: "Portal", task: "Send letter", status: "Done" });
  });
});
