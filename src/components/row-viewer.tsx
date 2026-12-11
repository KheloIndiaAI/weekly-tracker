// A row opened to read: every cell as it is in the sheet.
import { useEffect, useRef, type ReactNode } from "react";
import { Pencil } from "lucide-react";
import { cellLabel, contentCells } from "@/lib/cells";
import type { FillCell, Row } from "@/lib/sheet";
import type { Layout } from "@/lib/users";
import { CellExtrasInline } from "./cell-extras";
import { RichText } from "./sheet-views";
import { btn, label, Sheet } from "./ui";
import type { CellExtras } from "./use-cell-extras";

function fillOf(row: Row, key: FillCell): string {
  const fill = row.fills[key] ?? (row.highlight !== "none" ? row.highlight : null);
  return fill && fill !== "none" ? `hl-${fill}` : "bg-raised/70";
}

export function RowViewer({
  row,
  layout,
  sectionName,
  serial,
  focusCell,
  comment,
  extras,
  onEdit,
  onClose,
}: {
  row: Row;
  layout: Layout;
  sectionName: string;
  serial: number | null;
  /** The cell that was tapped, scrolled into view. */
  focusCell: FillCell | null | undefined;
  /** The row's box from the Comments column. */
  comment: ReactNode;
  extras: CellExtras;
  /** Set when this login may edit; opens the editor for this row. */
  onEdit?: () => void;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const tracker = layout === "tracker";

  useEffect(() => {
    if (!focusCell) return;
    const el = rootRef.current?.querySelector(`[data-cell="${focusCell}"]`);
    requestAnimationFrame(() => el?.scrollIntoView({ block: "center", behavior: "smooth" }));
  }, [focusCell]);

  // Short cells share a line; long text gets the full width. Status and next step sit side by side.
  const SHORT: FillCell[] = tracker ? ["responsibility"] : [];
  const PAIR: FillCell[] = ["status", "nextSteps"];
  const groups: FillCell[][] = [];
  for (const key of contentCells(layout)) {
    const kind = SHORT.includes(key) ? "short" : PAIR.includes(key) ? "pair" : "full";
    const last = groups.at(-1);
    const lastKind = last && (SHORT.includes(last[0]) ? "short" : PAIR.includes(last[0]) ? "pair" : "full");
    if (last && kind !== "full" && kind === lastKind) last.push(key);
    else groups.push([key]);
  }

  return (
    <Sheet
      title={`${tracker ? "Task" : "Activity"}${serial ? ` ${serial}` : ""}`}
      subtitle={sectionName}
      onClose={onClose}
      footer={
        <div className="flex items-center gap-2">
          {onEdit && (
            <button type="button" className={`${btn.primary} min-h-11`} onClick={onEdit}>
              <Pencil className="h-4 w-4" aria-hidden /> Edit row
            </button>
          )}
          <button type="button" className={`${btn.secondary} min-h-11 ${onEdit ? "" : "flex-1 sm:flex-none sm:px-6"}`} onClick={onClose}>
            Close
          </button>
          <span className="ml-auto hidden text-xs text-muted sm:block">View only</span>
        </div>
      }
    >
      <div ref={rootRef} className="space-y-3">
        {groups.map((group, i) => (
          <div key={i} className={group.length > 1 ? `grid gap-3 ${group.length > 2 ? "grid-cols-2 sm:grid-cols-3" : "sm:grid-cols-2"}` : ""}>
            {group.map((key) => (
              <section key={key} data-cell={key} className="min-w-0 scroll-mt-4">
                <h3 className={`${label} break-words leading-snug`}>{cellLabel(layout, key)}</h3>
                <div className={`min-h-9 whitespace-pre-wrap break-words rounded-lg px-3 py-1.5 text-sm leading-relaxed ${fillOf(row, key)}`}>
                  {row[key] ? (
                    <RichText text={row[key]} className={key === "task" && row.text !== "normal" ? `tx-${row.text}` : ""} />
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </div>
                <CellExtrasInline rowId={row.id} cell={key} extras={extras} />
              </section>
            ))}
          </div>
        ))}
        {comment && (
          <section>
            <h3 className={label}>Comments</h3>
            <div className="rounded-lg border border-line p-2">{comment}</div>
          </section>
        )}
      </div>
    </Sheet>
  );
}
