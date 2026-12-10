import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CalendarClock, Maximize2, MessageSquare, Pencil, Plus } from "lucide-react";
import { InlineCell } from "./inline-cell";
import { cellKey, type CommentIndex } from "@/lib/comments";
import { formatDay, formatSheetDate } from "@/lib/dates";
import { toRuns } from "@/lib/richtext";
import {
  dueDateOf,
  dueTone,
  LAYOUT_COLUMNS,
  SECTION_NAME,
  type ColumnKey,
  type DueTone,
  type FillCell,
  type Row,
  type RowFields,
  type Section,
} from "@/lib/sheet";
import type { Layout } from "@/lib/users";
import { PriorityChip } from "./ui";

export interface ViewProps {
  layout: Layout;
  weekOf: string;
  today: string;
  sections: Section[];
  serial: Map<string, number>;
  filtered: boolean;
  flashId: string | null;
  /** Hides everything that edits: add buttons, group tools. */
  readOnly: boolean;
  notes: CommentIndex;
  /** cell is the column tapped, so its comments can open straight away. */
  onOpenRow: (rowId: string, cell?: FillCell | null) => void;
  /** When given, clicking a cell edits just that cell in place. */
  onEditCell?: (rowId: string, patch: Partial<RowFields>) => void;
  onOpenSection: (sectionId: string) => void;
  onAddRow: (sectionId: string) => void;
  /** Phones: shrinks the text so every column fits the screen width. Taps open the whole row instead of editing in place. */
  zoom?: number;
}

export function RichText({ text, className = "" }: { text: string; className?: string }) {
  if (!text) return null;
  return (
    <span className={`rich ${className}`}>
      {toRuns(text).map((run, i) => (run.bold ? <strong key={i}>{run.text}</strong> : <Fragment key={i}>{run.text}</Fragment>))}
    </span>
  );
}

function fillClass(row: Row, key: FillCell): string {
  const fill = row.fills[key] ?? (row.highlight !== "none" ? row.highlight : null);
  if (fill && fill !== "none") return `hl-${fill}`;
  if (key === "priority" && row.priority) return `pr-${row.priority}`;
  return "";
}

const DUE_TEXT: Record<DueTone, string> = {
  overdue: "font-semibold text-danger",
  soon: "font-semibold text-warn",
  later: "",
  done: "text-muted line-through decoration-1",
  none: "",
};

function DueLabel({ row, weekOf, today, short = false }: { row: Row; weekOf: string; today: string; short?: boolean }) {
  const due = dueDateOf(row, weekOf);
  if (!due) return null;
  const tone = dueTone(row, weekOf, today);
  return (
    <span className={DUE_TEXT[tone]}>
      {short ? formatDay(due, true) : formatSheetDate(due)}
      {tone === "overdue" && <span className="block text-[11px] font-semibold uppercase tracking-wide">Overdue</span>}
    </span>
  );
}

function cellContent(key: ColumnKey, row: Row, props: ViewProps): ReactNode {
  switch (key) {
    case "sno":
      return props.serial.get(row.id);
    case "days":
      return row.days;
    case "priority":
      return row.priority;
    case "due":
      return <DueLabel row={row} weekOf={props.weekOf} today={props.today} />;
    case "task":
      return <RichText text={row.task} className={row.text === "normal" ? "" : `tx-${row.text}`} />;
    case "component":
      return <RichText text={row.component} className="font-semibold" />;
    case "section":
      return null;
    default:
      return <RichText text={row[key]} />;
  }
}

function SectionTools({ section, props, align = "center" }: { section: Section; props: ViewProps; align?: "center" | "end" }) {
  const noun = SECTION_NAME[props.layout].toLowerCase();
  if (props.readOnly) return null;
  return (
    <span className={`no-print inline-flex gap-1 ${align === "center" ? "justify-center" : ""}`}>
      <button
        type="button"
        className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-muted hover:bg-surface hover:text-ink"
        onClick={(event) => {
          event.stopPropagation();
          props.onAddRow(section.id);
        }}
        aria-label={`Add a row to ${section.component}`}
        title="Add a row"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden /> Add
      </button>
      <button
        type="button"
        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-surface hover:text-ink"
        onClick={(event) => {
          event.stopPropagation();
          props.onOpenSection(section.id);
        }}
        aria-label={`Edit ${noun} ${section.component}`}
        title={`Edit ${noun}`}
      >
        <Pencil className="h-3.5 w-3.5" aria-hidden />
      </button>
    </span>
  );
}

function useFlashScroll(flashId: string | null, root: HTMLElement | null) {
  useLayoutEffect(() => {
    if (!flashId || !root) return;
    const el = root.querySelector<HTMLElement>(`[data-row="${flashId}"]`);
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [flashId, root]);
}

/** The least width (at normal text size) that keeps a short column's words whole when the table is shrunk. */
const SHRUNK_MIN: Partial<Record<string, number>> = {
  sno: 30,
  days: 44,
  priority: 62,
  due: 74,
  owner: 72,
  responsibility: 74,
  section: 70,
  component: 74,
};

/** Column widths, as a share of the table, for a table shrunk to `across` layout pixels. */
function shrunkWidths(columns: { key: string; width: number }[], across: number): number[] {
  const total = columns.reduce((sum, c) => sum + c.width, 0);
  const scale = across / total;
  const fixed = columns.map((c) => ((SHRUNK_MIN[c.key] ?? 0) > c.width * scale ? SHRUNK_MIN[c.key]! : null));
  const flexTotal = columns.reduce((sum, c, i) => (fixed[i] === null ? sum + c.width : sum), 0);
  const left = Math.max(across - fixed.reduce<number>((sum, w) => sum + (w ?? 0), 0), 0);
  return columns.map((c, i) => ((fixed[i] ?? (flexTotal ? (c.width / flexTotal) * left : 0)) / across) * 100);
}

export function SheetTable(props: ViewProps) {
  const { layout, sections } = props;
  // `zoom` shrinks the whole table so it fits the screen without sideways scrolling, where the browser can do it.
  const zoom = props.zoom && typeof CSS !== "undefined" && CSS.supports("zoom", "0.5") ? props.zoom : 1;
  const shrunk = zoom !== 1;
  const columns = LAYOUT_COLUMNS[layout];
  const ref = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLTableSectionElement>(null);
  useFlashScroll(props.flashId, ref.current);

  // Group bands stick just under the header row, whatever height it wraps to.
  useLayoutEffect(() => {
    const h = headRef.current?.getBoundingClientRect().height;
    if (h && ref.current) ref.current.style.setProperty("--head-h", `${Math.round(h / zoom) - 1}px`);
  });

  // Columns share the page width in the sheet's own proportions. While the sheet fits, the page itself scrolls
  // and the header row stays pinned under the top bar; only a narrower window gets a scroll box of its own.
  const total = columns.reduce((sum, c) => sum + c.width, 0);
  const minWidth = Math.round(total * 0.72);
  const [fits, setFits] = useState(true);
  const [across, setAcross] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => {
      setFits(shrunk || el.clientWidth >= minWidth);
      setAcross(Math.round(el.getBoundingClientRect().width / zoom));
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, [minWidth, shrunk, zoom]);
  const widths = shrunk && across > 0 ? shrunkWidths(columns, across) : null;
  const [active, setActive] = useState<{ rowId: string; cell: FillCell } | null>(null);
  const inline = !props.readOnly && !shrunk && props.onEditCell ? props.onEditCell : null;

  const openOnKey = (rowId: string) => (event: React.KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      props.onOpenRow(rowId);
    }
  };

  return (
    <div
      ref={ref}
      className={`sheet-scroll ${fits ? "fit" : "scroll"} ${shrunk ? "shrunk" : ""} rounded-xl border border-line bg-surface shadow-sm`}
      // The pinned header and group bands sit in the shrunk table's own units.
      style={shrunk ? ({ zoom, "--stick-top": `calc((3.5rem + env(safe-area-inset-top)) / ${zoom})` } as React.CSSProperties) : undefined}
    >
      <table className={`sheet-table ${layout} w-full table-fixed`} style={{ minWidth: shrunk ? undefined : fits ? minWidth : Math.round(total * 0.9) }}>
        <colgroup>
          {columns.map((c, index) => (
            <col key={c.key} style={{ width: `${(widths ? widths[index] : (c.width / total) * 100).toFixed(2)}%` }} />
          ))}
        </colgroup>
        <thead ref={headRef}>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sections.map((section) => (
            <Fragment key={section.id}>
              {layout === "activity" && (
                <tr>
                  <td colSpan={columns.length} className="band">
                    <span className="inline-flex items-center gap-3">
                      <RichText text={section.component} />
                      <SectionTools section={section} props={props} />
                    </span>
                  </td>
                </tr>
              )}
              {section.rows.length === 0 && (
                <tr>
                  {layout === "tracker" && (
                    <td className="bg-component text-center font-semibold" colSpan={2}>
                      {section.component}
                      <div className="mt-1">
                        <SectionTools section={section} props={props} />
                      </div>
                    </td>
                  )}
                  <td colSpan={layout === "tracker" ? columns.length - 2 : columns.length} className="text-center text-sm text-muted">
                    {props.filtered ? "No matching rows." : "No rows yet."}{" "}
                    {!props.filtered && !props.readOnly && (
                      <button type="button" className="no-print font-semibold text-accent-ink underline" onClick={() => props.onAddRow(section.id)}>
                        Add one
                      </button>
                    )}
                  </td>
                </tr>
              )}
              {section.rows.map((row, i) => (
                <tr
                  key={row.id}
                  data-row={row.id}
                  className={`task-row ${props.flashId === row.id ? "flash" : ""}`}
                  tabIndex={0}
                  onClick={(event) => {
                    const td = (event.target as HTMLElement).closest("td");
                    if (td?.classList.contains("editing")) return;
                    const cell = td?.dataset.cell as FillCell | undefined;
                    if (inline && cell) setActive({ rowId: row.id, cell });
                    else props.onOpenRow(row.id, cell);
                  }}
                  onKeyDown={(event) => {
                    if ((event.target as HTMLElement).closest("td.editing")) return;
                    openOnKey(row.id)(event);
                  }}
                >
                  {columns.map((c) => {
                    if (c.key === "section") {
                      return i === 0 ? (
                        <td
                          key={c.key}
                          rowSpan={section.rows.length}
                          className="bg-component text-center font-semibold"
                          onClick={(event) => {
                            event.stopPropagation();
                            props.onOpenSection(section.id);
                          }}
                        >
                          <RichText text={section.component} />
                          <div className="mt-2">
                            <SectionTools section={section} props={props} />
                          </div>
                        </td>
                      ) : null;
                    }
                    if (c.key === "sno") {
                      const open = props.notes.openByRow.get(row.id) ?? 0;
                      return (
                        <td
                          key={c.key}
                          className={`cell whitespace-nowrap text-center text-muted ${inline ? "row-handle" : ""}`}
                          title={inline ? "Open the whole row" : undefined}
                        >
                          {cellContent(c.key, row, props)}
                          {inline && <Maximize2 className="no-print row-handle-icon mx-auto mt-1 h-3.5 w-3.5" aria-hidden />}
                          {open > 0 && (
                            <span
                              className="no-print mx-auto mt-1 flex w-fit items-center gap-0.5 rounded-full bg-warn-soft px-1.5 text-[11px] font-semibold text-warn"
                              title={`${open} open comment${open === 1 ? "" : "s"}`}
                            >
                              <MessageSquare className="h-3 w-3" aria-hidden />
                              {open}
                            </span>
                          )}
                        </td>
                      );
                    }
                    const noted = props.notes.openCells.has(cellKey(row.id, c.key as FillCell));
                    if (inline && active?.rowId === row.id && active.cell === c.key) {
                      return (
                        <td key={c.key} data-cell={c.key} className={`cell editing ${fillClass(row, c.key as FillCell)}`}>
                          <InlineCell
                            row={row}
                            cell={c.key as FillCell}
                            weekOf={props.weekOf}
                            onSave={(patch) => {
                              setActive(null);
                              inline(row.id, patch);
                            }}
                            onCancel={() => setActive(null)}
                            onOpenRow={(cell) => {
                              setActive(null);
                              props.onOpenRow(row.id, cell ?? undefined);
                            }}
                          />
                        </td>
                      );
                    }
                    return (
                      <td
                        key={c.key}
                        data-cell={c.key}
                        className={`cell ${c.center ? "text-center" : ""} ${fillClass(row, c.key as FillCell)} ${noted ? "has-note" : ""} ${inline ? "editable" : ""}`}
                        title={noted ? "Has comments" : inline ? "Click to edit" : undefined}
                      >
                        {cellContent(c.key, row, props)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CardBlock({ title, text, fill }: { title: string; text: string; fill: string }) {
  if (!text) return null;
  return (
    <div className={`rounded-lg px-2.5 py-2 ${fill || "bg-raised/70"}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{title}</p>
      <p className="mt-0.5 whitespace-pre-wrap text-sm leading-relaxed">
        <RichText text={text} />
      </p>
    </div>
  );
}

export function SheetCards(props: ViewProps) {
  const { layout, sections } = props;
  const ref = useRef<HTMLDivElement>(null);
  useFlashScroll(props.flashId, ref.current);
  const tracker = layout === "tracker";

  return (
    <div ref={ref} className="space-y-5">
      {sections.map((section) => (
        <section key={section.id} aria-label={section.component}>
          <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-10 -mx-3 mb-2 flex items-center gap-2 border-b border-line bg-page/95 px-3 py-2 backdrop-blur sm:-mx-5 sm:px-5">
            <h2 className="min-w-0 flex-1 text-sm font-semibold leading-snug">
              <RichText text={section.component} />
              <span className="ml-1.5 font-normal text-muted">· {section.rows.length}</span>
            </h2>
            <SectionTools section={section} props={props} align="end" />
          </div>
          {section.rows.length === 0 && (
            <p className="rounded-xl border border-dashed border-line-strong px-3 py-4 text-center text-sm text-muted">
              {props.filtered ? "No matching rows." : "No rows yet."}
            </p>
          )}
          <ul className="space-y-2.5">
            {section.rows.map((row) => {
              const fill = row.highlight !== "none" ? `hl-${row.highlight}` : "bg-surface";
              const due = dueDateOf(row, props.weekOf);
              return (
                <li key={row.id} data-row={row.id}>
                  <button
                    type="button"
                    onClick={() => props.onOpenRow(row.id)}
                    className={`${fill} ${props.flashId === row.id ? "flash" : ""} block w-full rounded-2xl border border-line p-3.5 text-left shadow-sm transition-transform active:scale-[0.99]`}
                  >
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-semibold text-muted">#{props.serial.get(row.id)}</span>
                      {(props.notes.openByRow.get(row.id) ?? 0) > 0 && (
                        <span className="no-print inline-flex items-center gap-0.5 rounded-full bg-warn-soft px-1.5 py-0.5 font-semibold text-warn">
                          <MessageSquare className="h-3 w-3" aria-hidden />
                          {props.notes.openByRow.get(row.id)}
                        </span>
                      )}
                      {!tracker && row.component && (
                        <span className={`rounded-md px-1.5 py-0.5 font-semibold ${fillClass(row, "component") || "bg-raised"}`}>
                          <RichText text={row.component} />
                        </span>
                      )}
                      <PriorityChip priority={row.priority} />
                      {due && (
                        <span className="ml-auto inline-flex items-center gap-1 rounded-md bg-surface/70 px-1.5 py-0.5">
                          <CalendarClock className="h-3.5 w-3.5 text-muted" aria-hidden />
                          <DueLabel row={row} weekOf={props.weekOf} today={props.today} short />
                        </span>
                      )}
                    </div>
                    {row.task && (
                      <p className={`mt-2 whitespace-pre-wrap text-[15px] leading-snug ${fillClass(row, "task") ? `${fillClass(row, "task")} -mx-1 rounded px-1` : ""}`}>
                        <RichText text={row.task} className={row.text === "normal" ? "font-medium" : `tx-${row.text}`} />
                      </p>
                    )}
                    {tracker && (row.owner || row.responsibility) && (
                      <p className="mt-1.5 text-xs text-muted">{[row.owner, row.responsibility].filter(Boolean).join(" · ")}</p>
                    )}
                    {(row.status || row.nextSteps) && (
                      <div className="mt-2.5 grid gap-2">
                        <CardBlock title={tracker ? "Status" : "Status (as on date)"} text={row.status} fill={fillClass(row, "status")} />
                        <CardBlock title={tracker ? "Next steps" : "Next step"} text={row.nextSteps} fill={fillClass(row, "nextSteps")} />
                      </div>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
