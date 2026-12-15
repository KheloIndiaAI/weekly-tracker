import { describe, expect, it } from "vitest";
import { exportPdf, pdfFileName, pdfText } from "./pdf-export";
import { blankRow, type Week } from "./sheet";

describe("pdfText", () => {
  it("drops the bold markers and swaps letters the PDF's fonts lack", () => {
    expect(pdfText("**Sports** budget ₹5 cr")).toBe("Sports budget Rs. 5 cr");
    expect(pdfText("Review – done “ok”")).toBe("Review – done “ok”");
    expect(pdfText("नमस्ते")).toBe("??????");
  });
});

describe("exportPdf", () => {
  const week: Week = {
    pmu: "sgm",
    weekOf: "2026-12-07",
    createdAt: "2026-12-07T10:00:00.000Z",
    updatedAt: "2026-12-08T10:00:00.000Z",
    updatedBy: "Test",
    sections: [
      {
        id: "s1",
        component: "India Expo 2027",
        rows: [blankRow({ component: "Steering Committee", task: "3rd meeting", status: "Under preparation", nextSteps: "To be presented", highlight: "green" })],
      },
    ],
  };

  it("makes a landscape A4 PDF", async () => {
    const blob = await exportPdf(week);
    const text = await blob.text();
    expect(text.startsWith("%PDF")).toBe(true);
    // A4 landscape is 841.89 x 595.28 points.
    expect(text).toMatch(/\/MediaBox \[0 0 841\.88\d* 595\.27\d*\]|\/MediaBox \[0 0 841\.89\d* 595\.28\d*\]/);
  });

  it("names the file like the Excel one", () => {
    expect(pdfFileName(week)).toBe("Activity Tracker - SGM - 7 – 11 Dec 2026.pdf");
  });
});
