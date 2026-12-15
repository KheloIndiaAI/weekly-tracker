import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Bold, Maximize2, MessageSquarePlus, Paperclip } from "lucide-react";
import { formatStyle } from "@/lib/cell-style";
import type { FillCell, Row, RowFields } from "@/lib/sheet";
import { toggleBold } from "./editors";
import type { CellExtras, PopupKind } from "./use-cell-extras";

type TextKey = FillCell;
const LONG: FillCell[] = ["task", "status", "nextSteps"];

/**
 * Edits one cell where it sits in the sheet, like Excel.
 * Text saves when you click away, press Tab or Ctrl + Enter; Esc puts it back. Short fields also save on Enter.
 */
export function InlineCell({
  row,
  cell,
  onSave,
  onCancel,
  onOpenRow,
  extras,
  bare,
}: {
  row: Row;
  cell: FillCell;
  /** Only the box, in this look, for a place with its own tools, such as a slide. */
  bare?: string;
  onSave: (patch: Partial<RowFields>) => void;
  onCancel: () => void;
  /** Opens the full row. */
  onOpenRow: () => void;
  /** For the cell's comment and documents. */
  extras?: CellExtras;
}) {
  const finished = useRef(false);
  const finish = (patch: Partial<RowFields> | null) => {
    if (finished.current) return;
    finished.current = true;
    if (patch) onSave(patch);
    else onCancel();
  };

  return <TextCell row={row} cell={cell} finish={finish} onOpenRow={onOpenRow} extras={extras} bare={bare} />;
}

function TextCell({
  row,
  cell,
  finish,
  onOpenRow,
  extras,
  bare,
}: {
  row: Row;
  bare?: string;
  cell: TextKey;
  finish: (patch: Partial<RowFields> | null) => void;
  onOpenRow: () => void;
  extras?: CellExtras;
}) {
  const original = row[cell];
  const [value, setValue] = useState(original);
  const ref = useRef<HTMLTextAreaElement>(null);
  const long = LONG.includes(cell);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  const tidy = () => (cell === "task" || cell === "component" ? value.trim() : value.replace(/\s+$/, ""));

  const commit = () => {
    const next = tidy();
    finish(next === original ? null : { [cell]: next });
  };

  // A row can leave the page while it is being typed in (a colleague adds a row above it), and no blur follows.
  // What was typed is saved then. An untouched cell is left alone.
  const [opened] = useState(original);
  const saveOnLeave = useRef(() => {});
  saveOnLeave.current = () => {
    const next = tidy();
    if (next !== opened && next !== original) finish({ [cell]: next });
  };
  useEffect(() => () => saveOnLeave.current(), []);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      finish(null);
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey || (!long && !event.shiftKey))) {
      event.preventDefault();
      commit();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "b" && long) {
      event.preventDefault();
      toggleBold(ref.current, value, setValue);
    }
  };

  // Buttons below keep the focus in the box, so pressing them does not count as clicking away.
  const keep = (event: React.MouseEvent) => event.preventDefault();
  const tool = "inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-muted hover:bg-raised hover:text-ink";
  /** Saves the cell, then opens its comment or documents beside it. */
  const openExtra = (kind: PopupKind) => (event: React.MouseEvent<HTMLButtonElement>) => {
    const anchor = (event.currentTarget.closest("td") ?? event.currentTarget).getBoundingClientRect();
    commit();
    extras?.open(row.id, cell, kind, anchor);
  };

  const box = (className: string) => (
    <textarea
      ref={ref}
      value={value}
      rows={1}
      aria-label="Cell text"
      style={formatStyle(row.formats?.[cell])}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={onKeyDown}
      onBlur={commit}
      className={className}
    />
  );
  if (bare !== undefined) return box(bare);

  return (
    <div className="-mx-1">
      {box(`block w-full resize-none rounded-md bg-surface px-1 leading-[inherit] text-ink outline-none ring-2 ring-accent [field-sizing:content] ${cell === "component" ? "font-semibold" : ""}`)}
      <div className="no-print mt-1 flex flex-wrap items-center gap-0.5">
        {long && (
          <button type="button" className={tool} onMouseDown={keep} onClick={() => toggleBold(ref.current, value, setValue)} title="Bold (Ctrl + B)" aria-label="Bold">
            <Bold className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          className={tool}
          onMouseDown={keep}
          onClick={() => {
            commit();
            onOpenRow();
          }}
          title="Open the whole row: colours, move, delete"
        >
          <Maximize2 className="h-3.5 w-3.5" aria-hidden /> Row
        </button>
        {extras?.canNote && (
          <button type="button" className={tool} onMouseDown={keep} onClick={openExtra("note")} title="Comment on this cell" aria-label="Comment on this cell">
            <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
        {extras?.canUpload && (
          <button type="button" className={tool} onMouseDown={keep} onClick={openExtra("documents")} title="Documents on this cell" aria-label="Documents on this cell">
            <Paperclip className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
        <span className="ml-auto hidden text-[11px] text-muted lg:inline">{long ? "Ctrl+Enter saves · Esc cancels" : "Enter saves · Esc cancels"}</span>
      </div>
    </div>
  );
}
