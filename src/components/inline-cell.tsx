import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Bold, Maximize2, MessageSquarePlus } from "lucide-react";
import { addDays, daysBetween, formatDay } from "@/lib/dates";
import { dueDateOf, PRIORITIES, type FillCell, type Row, type RowFields } from "@/lib/sheet";
import { toggleBold } from "./editors";

type TextKey = "component" | "task" | "owner" | "responsibility" | "status" | "nextSteps";
const LONG: FillCell[] = ["task", "status", "nextSteps"];

/**
 * Edits one cell where it sits in the sheet, like Excel.
 * Text saves when you click away, press Tab or Ctrl + Enter; Esc puts it back. Short fields also save on Enter.
 */
export function InlineCell({
  row,
  cell,
  weekOf,
  onSave,
  onCancel,
  onOpenRow,
}: {
  row: Row;
  cell: FillCell;
  weekOf: string;
  onSave: (patch: Partial<RowFields>) => void;
  onCancel: () => void;
  /** Opens the full row; with a cell, at that cell's comments. */
  onOpenRow: (cell?: FillCell) => void;
}) {
  const finished = useRef(false);
  const finish = (patch: Partial<RowFields> | null) => {
    if (finished.current) return;
    finished.current = true;
    if (patch) onSave(patch);
    else onCancel();
  };

  if (cell === "priority") {
    return (
      <div className="-mx-1 flex flex-col gap-1" role="radiogroup" aria-label="Priority" onKeyDown={(e) => e.key === "Escape" && finish(null)}>
        {PRIORITIES.map((p, i) => (
          <button
            key={p}
            type="button"
            role="radio"
            autoFocus={row.priority ? row.priority === p : i === 0}
            aria-checked={row.priority === p}
            className={`whitespace-nowrap rounded-md px-0.5 py-1 text-[11px] font-semibold pr-${p} ${row.priority === p ? "ring-2 ring-current" : "opacity-80 hover:opacity-100"}`}
            onClick={() => finish(row.priority === p ? null : { priority: p })}
          >
            {p}
          </button>
        ))}
        <button type="button" className="rounded-md py-1 text-[11px] text-muted hover:bg-raised" onClick={() => finish(row.priority ? { priority: null } : null)}>
          None
        </button>
      </div>
    );
  }

  if (cell === "days" || cell === "due") {
    return <NumberOrDate row={row} cell={cell} weekOf={weekOf} finish={finish} />;
  }

  return <TextCell row={row} cell={cell as TextKey} finish={finish} onOpenRow={onOpenRow} />;
}

function TextCell({
  row,
  cell,
  finish,
  onOpenRow,
}: {
  row: Row;
  cell: TextKey;
  finish: (patch: Partial<RowFields> | null) => void;
  onOpenRow: (cell?: FillCell) => void;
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

  const commit = () => {
    const next = cell === "task" || cell === "component" ? value.trim() : value.replace(/\s+$/, "");
    finish(next === original ? null : { [cell]: next });
  };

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

  return (
    <div className="-mx-1">
      <textarea
        ref={ref}
        value={value}
        rows={1}
        aria-label="Cell text"
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
        className={`block w-full resize-none rounded-md bg-surface px-1 leading-[inherit] text-ink outline-none ring-2 ring-accent [field-sizing:content] ${
          cell === "component" ? "font-semibold" : ""
        }`}
      />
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
            onOpenRow(cell);
          }}
          title="Comment on this cell"
        >
          <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden /> Comment
        </button>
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
        <span className="ml-auto hidden text-[11px] text-muted lg:inline">{long ? "Ctrl+Enter saves · Esc cancels" : "Enter saves · Esc cancels"}</span>
      </div>
    </div>
  );
}

function NumberOrDate({
  row,
  cell,
  weekOf,
  finish,
}: {
  row: Row;
  cell: "days" | "due";
  weekOf: string;
  finish: (patch: Partial<RowFields> | null) => void;
}) {
  const start = cell === "days" ? (row.days === null ? "" : String(row.days)) : (dueDateOf(row, weekOf) ?? "");
  const [value, setValue] = useState(start);

  const commit = () => {
    if (value === start) return finish(null);
    if (cell === "days") {
      const n = value === "" ? null : Math.trunc(Number(value));
      return finish({ days: n !== null && Number.isFinite(n) ? n : null, dueDate: null });
    }
    // A picked date is kept as a day count, so it follows the sheet like the Excel formula.
    finish(value ? { dueDate: null, days: daysBetween(weekOf, value) + 1 } : { dueDate: null, days: null });
  };

  return (
    <div>
      <input
        autoFocus
        type={cell === "days" ? "number" : "date"}
        inputMode={cell === "days" ? "numeric" : undefined}
        value={value}
        aria-label={cell === "days" ? "Days" : "Expected date"}
        onChange={(event) => setValue(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            finish(null);
          } else if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
        }}
        className="w-full min-w-0 rounded-md bg-surface px-1 py-1 text-center text-sm outline-none ring-2 ring-accent"
      />
      {cell === "days" && value !== "" && Number.isFinite(Number(value)) && (
        <span className="mt-1 block text-[11px] text-muted">→ {formatDay(addDays(weekOf, Math.trunc(Number(value)) - 1), true)}</span>
      )}
    </div>
  );
}
