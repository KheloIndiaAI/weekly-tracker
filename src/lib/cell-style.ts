import type { CSSProperties } from "react";
import { BASE_SIZE, type CellFormat, type SheetFont } from "./sheet";

/** Each font, with ones of much the same shape for a device that doesn't have it. */
const FONT_STACK: Record<SheetFont, string> = {
  Calibri: 'Calibri, Carlito, "Segoe UI", sans-serif',
  Arial: "Arial, Helvetica, sans-serif",
  "Times New Roman": '"Times New Roman", Times, serif',
  Cambria: "Cambria, Caladea, Georgia, serif",
};

export function formatStyle(format: CellFormat | undefined): CSSProperties | undefined {
  if (!format) return undefined;
  return {
    fontFamily: format.font && FONT_STACK[format.font],
    // Relative to the sheet's own size, so it keeps its proportion on paper.
    fontSize: format.size ? `${format.size / BASE_SIZE}em` : undefined,
    fontWeight: format.bold ? 700 : undefined,
    fontStyle: format.italic ? "italic" : undefined,
    textDecorationLine: format.underline ? "underline" : undefined,
    color: format.color,
    textAlign: format.align,
  };
}

/** Lets a picked colour or bold through to text that has its own. */
export const formatClass = (format: CellFormat | undefined): string => `${format?.color ? "fmt-color" : ""} ${format?.bold ? "fmt-bold" : ""}`.trim();
