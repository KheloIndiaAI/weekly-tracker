// Chooses how to read an uploaded sheet by its kind. Every kind is read on this device.
import { extensionOf } from "./cells";
import { importWorkbook } from "./excel";
import type { ImportResult } from "./import-rows";
import type { Progress } from "./ocr";
import type { Layout } from "./users";

const PICTURES = ["png", "jpg", "jpeg", "webp", "bmp", "gif"];

export const IMPORT_ACCEPT = [".xlsx", ".xlsm", ".csv", ".pdf", ".docx", ...PICTURES.map((ext) => `.${ext}`)].join(",");

/** Kinds people try that can't be read, with what to do instead. */
const SAVE_AS: Record<string, string> = {
  xls: "Old .xls files can't be read. Open it in Excel, save it as .xlsx and import that.",
  doc: "Old .doc files can't be read. Open it in Word, save it as .docx or PDF and import that.",
  ods: "Save the sheet as .xlsx and import that.",
  odt: "Save the document as .docx or PDF and import that.",
  ppt: "Save the slides as PDF and import that.",
  pptx: "Save the slides as PDF and import that.",
  heic: "HEIC photos can't be opened here. Save the photo as JPG and import that.",
  tif: "TIFF pictures can't be opened here. Save it as JPG, PNG or PDF and import that.",
  tiff: "TIFF pictures can't be opened here. Save it as JPG, PNG or PDF and import that.",
};

async function fromPictures(pictures: Blob[], layout: Layout, onProgress?: Progress): Promise<ImportResult> {
  const [{ readPictures, pictureFrom }, { sheetFromPages }] = await Promise.all([import("./ocr"), import("./pdf")]);
  return sheetFromPages(await readPictures(pictures.map(pictureFrom), onProgress), layout);
}

/** Reads one file, or several pictures taken as the pages of one sheet in the order of their names. */
export async function importFiles(files: File[], layout: Layout, onProgress?: Progress): Promise<ImportResult> {
  const [file] = files;
  if (files.every((f) => PICTURES.includes(extensionOf(f.name)))) {
    const inOrder = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    return fromPictures(inOrder, layout, onProgress);
  }
  if (files.length > 1) throw new Error("Choose one file, or several pictures of the pages of one sheet.");

  const ext = extensionOf(file.name);
  if (SAVE_AS[ext]) throw new Error(SAVE_AS[ext]);
  switch (ext) {
    case "xlsx":
    case "xlsm":
      return importWorkbook(await file.arrayBuffer(), layout);
    case "csv":
      return (await import("./grid-table")).importCsv(await file.arrayBuffer(), layout);
    case "pdf":
      return (await import("./pdf")).importPdf(await file.arrayBuffer(), layout, onProgress);
    case "docx": {
      const read = await (await import("./grid-table")).importDocx(await file.arrayBuffer(), layout);
      if (!("pictures" in read)) return read;
      // A document holding scans or photos of the sheet.
      const pictures = read.pictures.map((picture) => new Blob([new Uint8Array(picture.bytes)]));
      return fromPictures(pictures, layout, onProgress);
    }
    default:
      throw new Error("That kind of file can't be imported. Use Excel, CSV, PDF, Word or a picture.");
  }
}
