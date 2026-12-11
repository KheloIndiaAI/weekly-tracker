import { describe, expect, it } from "vitest";
import { cleanFileName, contentCells, documentType, formatSize } from "./cells";

describe("documents on cells", () => {
  it("accepts office files and pictures, and nothing a browser would run", () => {
    expect(documentType("Report.PDF")?.opens).toBe("browser");
    expect(documentType("minutes.docx")?.opens).toBe("viewer");
    expect(documentType("old.doc")?.opens).toBe("download");
    for (const name of ["page.html", "drawing.svg", "run.exe", "no-extension"]) expect(documentType(name)).toBeNull();
  });

  it("keeps a file's name without its folders or control characters", () => {
    expect(cleanFileName("C:\\fakepath\\a\u0000b.pdf")).toBe("ab.pdf");
    expect(cleanFileName("..")).toBe("file");
  });

  it("writes sizes in words people read", () => {
    expect(formatSize(900)).toBe("900 B");
    expect(formatSize(3 * 1024 * 1024)).toBe("3.0 MB");
  });

  it("leaves the officer column off the activity sheets", () => {
    expect(contentCells("tracker")).toContain("responsibility");
    expect(contentCells("activity")).not.toContain("responsibility");
  });
});
