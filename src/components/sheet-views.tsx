import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Maximize2, Pencil, Plus } from "lucide-react";
import { CellChips, CellMarks } from "./cell-extras";
import { InlineCell } from "./inline-cell";
import type { CellExtras } from "./use-cell-extras";
import { PriorityMark, StarButton } from "./priority";
import { formatClass, formatStyle } from "@/lib/cell-style";
import { toRuns } from "@/lib/richtext";
import type { DropPlace } from "@/lib/rows";
import { isDone, LAYOUT_COLUMNS, SECTION_NAME, type CellFormat, type ColumnDef, type ColumnKey, type FillCell, type Row, type RowFields, type Section } from "@/lib/sheet";
import type { Layout } from "@/lib/users";

/** Where a right-click landed: the row and cell, the pointer, and the cell's place on screen. */
export interface CellMenuAt {
  rowId: string;
  cell: FillCell | null;
  x: number;
  y: number;
  anchor: DOMRect;
}

export interface ViewProps {
  layout: Layout;
  sections: Section[];
  /** Each group's colour class, by name. */
  tones: ReadonlyMap<string, string>;
  /** Today's priorities, on the latest week only. A `locked` star only shows: this login can't take it off. */
  star?: { marked: ReadonlySet<string>; locked: ReadonlySet<string>; toggle: (rowId: string) => void };
  serial: Map<string, number>;
  filtered: boolean;
  flashId: string | null;
  /** That row was jumped to from elsewhere: it is brought to the middle and stays highlighted longer. */
  spotlight: boolean;
  /** Hides everything that edits: add buttons, group tools. */
  readOnly: boolean;
  /** What goes in the Comments column for a row. Left out when printing. */
  commentColumn?: (rowId: string, compact: boolean) => ReactNode;
  /** Comments and documents on single cells. Left out when printing. */
  extras?: CellExtras;
  /** cell is the column tapped, so the opened row can start at it. */
  onOpenRow: (rowId: string, cell?: FillCell | null) => void;
  /** Cells picked for the toolbar, as "rowId:cell". */
  selected?: ReadonlySet<string>;
  /** `add` keeps the cells already picked (Ctrl or Shift held). */
  onSelectCell?: (rowId: string, cell: FillCell, add: boolean) => void;
  /** Whole rows picked by their numbers. */
  selectedRows?: ReadonlySet<string>;
  /** `how`: just this row, add or remove it (its checkbox), or everything up to it (Shift). */
  onSelectRow?: (rowId: string, how: "one" | "toggle" | "range") => void;
  /** The checkbox at the head of the numbers: every row shown, or none. */
  onSelectAllRows?: (on: boolean) => void;
  /** Rows dragged by their numbers to a new place. */
  onMoveRows?: (ids: ReadonlySet<string>, place: DropPlace) => void;
  /** Right-click on a row. `cell` is null on the row number. */
  onCellMenu?: (menu: CellMenuAt) => void;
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
  return fill && fill !== "none" ? `hl-${fill}` : "";
}

function cellContent(key: ColumnKey, row: Row, props: ViewProps): ReactNode {
  switch (key) {
    case "sno":
      return props.serial.get(row.id);
    case "task":
      return <RichText text={row.task} className={row.text === "normal" ? "" : `tx-${row.text}`} />;
    case "component":
      return <RichText text={row.component} className="font-semibold" />;
    default:
      return <RichText text={row[key]} />;
  }
}

/** Whether a row has a star beside it: every open row on the latest week. */
const hasStar = ({ star }: ViewProps, row: Row) => Boolean(star) && !isDone(row);

function RowStar({ row, props, className = "" }: { row: Row; props: ViewProps; className?: string }) {
  const { star } = props;
  // A finished task can't be a priority.
  if (!star || !hasStar(props, row)) return null;
  if (star.locked.has(row.id)) {
    return (
      <span className={`no-print inline-flex h-6 w-6 shrink-0 items-center justify-center ${className}`}>
        <PriorityMark />
      </span>
    );
  }
  const task = `row ${props.serial.get(row.id) ?? ""}`;
  return <StarButton small marked={star.marked.has(row.id)} task={task} onToggle={() => star.toggle(row.id)} className={className} />;
}

type TableColumn = Omit<ColumnDef, "key"> & { key: ColumnKey | "comments"; min?: number };

/** The screen's columns: the sheet's own, plus the Comments column. */
function tableColumns({ layout, star, commentColumn }: ViewProps): TableColumn[] {
  // The number column is widened when a star sits beside each number.
  const columns: TableColumn[] = LAYOUT_COLUMNS[layout].map((c) => (c.key === "sno" && star ? { ...c, width: c.width + 20, min: 52 } : { ...c }));
  if (commentColumn) columns.push({ key: "comments", header: "Comments", width: 240, excel: 0 });
  return columns;
}

const emptyText = (filtered: boolean) => (filtered ? "No matching rows." : "No rows yet.");

/** The colour of a group. */
const toneOf = (props: ViewProps, section: Section): string => props.tones.get(section.component) || "";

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

const flashClass = ({ flashId, spotlight }: ViewProps, row: Row) => (flashId !== row.id ? "" : spotlight ? "spotlight" : "flash");

function useFlashScroll({ flashId, spotlight }: ViewProps, root: HTMLElement | null, sections: Section[]) {
  useLayoutEffect(() => {
    if (!flashId || !root) return;
    const el = root.querySelector<HTMLElement>(`[data-row="${flashId}"]`);
    el?.scrollIntoView({ block: spotlight ? "center" : "nearest", behavior: "smooth" });
    // Also when the rows change: a row hidden by a filter only appears once the filter is cleared.
  }, [flashId, spotlight, root, sections]);
}

/** The least width (at normal text size) that keeps a short column's words whole when the table is shrunk. */
const SHRUNK_MIN: Partial<Record<string, number>> = {
  sno: 30,
  comments: 44,
  responsibility: 74,
  component: 74,
};

/** Column widths, as a share of the table, for a table shrunk to `across` layout pixels. */
function shrunkWidths(columns: { key: string; width: number; min?: number }[], across: number): number[] {
  const total = columns.reduce((sum, c) => sum + c.width, 0);
  const scale = across / total;
  const fixed = columns.map((c) => {
    const min = c.min ?? SHRUNK_MIN[c.key] ?? 0;
    return min > c.width * scale ? min : null;
  });
  const flexTotal = columns.reduce((sum, c, i) => (fixed[i] === null ? sum + c.width : sum), 0);
  const left = Math.max(across - fixed.reduce<number>((sum, w) => sum + (w ?? 0), 0), 0);
  return columns.map((c, i) => ((fixed[i] ?? (flexTotal ? (c.width / flexTotal) * left : 0)) / across) * 100);
}

/** A clicked checkbox gives up the focus, or the next key press would make it show again. Keyboard users keep it. */
function dropFocusAfterClick(event: React.MouseEvent<HTMLLabelElement>) {
  const box = event.currentTarget.control;
  if (event.detail > 0) setTimeout(() => box?.blur());
}

export function SheetTable(props: ViewProps) {
  const { layout, sections } = props;
  // `zoom` shrinks the whole table so it fits the screen without sideways scrolling, where the browser can do it.
  const zoom = props.zoom && typeof CSS !== "undefined" && CSS.supports("zoom", "0.5") ? props.zoom : 1;
  const shrunk = zoom !== 1;
  const columns = tableColumns(props);
  const ref = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLTableSectionElement>(null);
  useFlashScroll(props, ref.current, sections);

  // Group bands stick just under the header row, whatever height it wraps to.
  useLayoutEffect(() => {
    const h = headRef.current?.getBoundingClientRect().height;
    if (h && ref.current) ref.current.style.setProperty("--head-h", `${Math.round(h / zoom) - 1}px`);
  });

  // Columns share the page width in the sheet's own proportions. While the sheet fits, the page itself scrolls
  // and the header row stays pinned under the top bar; only a narrower window gets a scroll box of its own.
  const total = columns.reduce((sum, c) => sum + c.width, 0);
  // The Comments column doesn't count towards it: the sheet tightens to keep that column on screen.
  const minWidth = Math.round(columns.reduce((sum, c) => (c.key === "comments" ? sum : sum + c.width), 0) * 0.72);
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

  // The dragged rows are held in a ref, so the very first drag-over already knows them.
  const dragged = useRef<ReadonlySet<string> | null>(null);
  const [drop, setDrop] = useState<DropPlace | null>(null);
  const endDrag = () => {
    dragged.current = null;
    setDrop(null);
  };
  /** Lets the dragged rows land on this table row: at the top of a group, or either side of a task row. */
  const dropOn = (sectionId: string, rowId?: string) => {
    const place = (event: React.DragEvent): DropPlace => {
      const box = event.currentTarget.getBoundingClientRect();
      return { sectionId, rowId, after: rowId ? event.clientY > box.top + box.height / 2 : undefined };
    };
    return {
      onDragOver: (event: React.DragEvent) => {
        if (!dragged.current) return;
        event.preventDefault();
        const next = place(event);
        if (drop?.sectionId !== sectionId || drop.rowId !== rowId || drop.after !== next.after) setDrop(next);
      },
      onDrop: (event: React.DragEvent) => {
        if (!dragged.current) return;
        event.preventDefault();
        props.onMoveRows?.(dragged.current, place(event));
        endDrag();
      },
    };
  };
  const selectable = Boolean(inline && props.onSelectRow);
  const shownIds = sections.flatMap((s) => s.rows.map((row) => row.id));
  const pickedShown = shownIds.filter((id) => props.selectedRows?.has(id)).length;
  const dropClass = (sectionId: string, rowId?: string) =>
    drop?.sectionId !== sectionId || drop.rowId !== rowId ? "" : rowId && !drop.after ? "drop-before" : "drop-after";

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
            // A star and a two-figure number have to sit side by side, however narrow the screen.
            <col key={c.key} style={{ width: !widths && c.key === "sno" && props.star ? "3.75rem" : `${(widths ? widths[index] : (c.width / total) * 100).toFixed(2)}%` }} />
          ))}
        </colgroup>
        <thead ref={headRef}>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col">
                {c.key === "sno" && selectable ? (
                  <span className={`row-no whitespace-nowrap ${pickedShown > 0 ? "picking" : ""}`}>
                    <span className="row-text">{c.header}</span>
                    <label className="no-print row-check" data-keeps-selection title="Select all rows" onClick={dropFocusAfterClick}>
                      <input
                        type="checkbox"
                        aria-label="Select all rows"
                        checked={shownIds.length > 0 && pickedShown === shownIds.length}
                        ref={(box) => {
                          if (box) box.indeterminate = pickedShown > 0 && pickedShown < shownIds.length;
                        }}
                        onChange={(event) => props.onSelectAllRows?.(event.target.checked)}
                      />
                    </label>
                  </span>
                ) : (
                  c.header
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sections.map((section, at) => (
            <Fragment key={section.id}>
              <tr className={`${toneOf(props, section) ? `toned ${toneOf(props, section)}` : ""} ${dropClass(section.id)}`} {...dropOn(section.id)}>
                <td colSpan={columns.length} className="band">
                  <span className="inline-flex items-center gap-3">
                    <RichText text={section.component} />
                    <SectionTools section={section} props={props} />
                  </span>
                </td>
              </tr>
              {section.rows.length === 0 && (
                <tr className={`toned tone-end ${toneOf(props, section)}`} {...dropOn(section.id)}>
                  <td colSpan={columns.length} className="text-center text-sm text-muted">
                    {emptyText(props.filtered)}{" "}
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
                  className={`task-row toned ${toneOf(props, section)} ${i === section.rows.length - 1 ? "tone-end" : ""} ${flashClass(props, row)} ${
                    props.selectedRows?.has(row.id) ? "row-picked" : ""
                  } ${dropClass(section.id, row.id)}`}
                  tabIndex={0}
                  {...dropOn(section.id, row.id)}
                  onContextMenu={(event) => {
                    const td = (event.target as HTMLElement).closest("td");
                    // The comments, and a cell being typed in, keep the browser's own menu.
                    if (!inline || !props.onCellMenu || !td || td.classList.contains("editing") || td.classList.contains("comments-cell")) return;
                    event.preventDefault();
                    const cell = (td.dataset.cell as FillCell | undefined) ?? null;
                    props.onCellMenu({ rowId: row.id, cell, x: event.clientX, y: event.clientY, anchor: td.getBoundingClientRect() });
                  }}
                  onClick={(event) => {
                    const td = (event.target as HTMLElement).closest("td");
                    if (td?.classList.contains("editing")) return;
                    const cell = td?.dataset.cell as FillCell | undefined;
                    const add = event.ctrlKey || event.metaKey || event.shiftKey;
                    if (inline && cell) props.onSelectCell?.(row.id, cell, add);
                    if (inline && cell && add) {
                      window.getSelection()?.removeAllRanges();
                      return;
                    }
                    if (inline && cell) setActive({ rowId: row.id, cell });
                    else props.onOpenRow(row.id, cell);
                  }}
                  onKeyDown={(event) => {
                    if ((event.target as HTMLElement).closest("td.editing, .row-check")) return;
                    openOnKey(row.id)(event);
                  }}
                >
                  {columns.map((c) => {
                    if (c.key === "comments") {
                      return (
                        // Clicks and keys here belong to the comments, not to the row.
                        <td key={c.key} className="comments-cell" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                          {props.commentColumn?.(row.id, shrunk)}
                        </td>
                      );
                    }
                    if (c.key === "sno") {
                      return (
                        <td
                          key={c.key}
                          className={`cell whitespace-nowrap text-center text-muted ${inline ? "row-handle select-none" : ""}`}
                          title={inline ? "Drag to move the row, click to open it" : undefined}
                          draggable={Boolean(inline && props.onMoveRows)}
                          onDragStart={(event) => {
                            // A picked row takes the other picked rows with it.
                            const ids = props.selectedRows?.has(row.id) ? props.selectedRows : new Set([row.id]);
                            event.dataTransfer.effectAllowed = "move";
                            event.dataTransfer.setData("text/plain", `${ids.size} ${ids.size === 1 ? "row" : "rows"}`);
                            dragged.current = ids;
                          }}
                          onDragEnd={endDrag}
                        >
                          <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
                            {/* A row without a star keeps its space, so the numbers stay in line. */}
                            {props.star && !hasStar(props, row) ? <span className="w-6" aria-hidden /> : <RowStar row={row} props={props} />}
                            {selectable ? (
                              // The checkbox takes the number's place while the row is pointed at or picked.
                              <span className="row-no">
                                <span className="row-text">{cellContent(c.key, row, props)}</span>
                                <label
                                  className="no-print row-check"
                                  title="Select this row (Shift + click for a range)"
                                  // Clicks here only tick the box; they don't open the row.
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    dropFocusAfterClick(event);
                                  }}
                                >
                                  <input
                                    type="checkbox"
                                    aria-label={`Select row ${props.serial.get(row.id) ?? ""}`}
                                    checked={props.selectedRows?.has(row.id) ?? false}
                                    onChange={(event) => props.onSelectRow?.(row.id, (event.nativeEvent as MouseEvent).shiftKey ? "range" : "toggle")}
                                  />
                                </label>
                              </span>
                            ) : (
                              cellContent(c.key, row, props)
                            )}
                          </span>
                          {inline && (
                            <button
                              type="button"
                              className="no-print row-handle-icon mx-auto mt-1 flex h-5 w-5 items-center justify-center rounded hover:bg-raised hover:text-ink"
                              aria-label={`Open row ${props.serial.get(row.id) ?? ""}`}
                              title="Open the whole row"
                              onClick={(event) => {
                                event.stopPropagation();
                                props.onOpenRow(row.id);
                              }}
                            >
                              <Maximize2 className="h-3.5 w-3.5" aria-hidden />
                            </button>
                          )}
                        </td>
                      );
                    }
                    if (inline && active?.rowId === row.id && active.cell === c.key) {
                      return (
                        <td key={c.key} data-cell={c.key} className={`cell editing ${fillClass(row, c.key as FillCell)}`}>
                          <InlineCell
                            row={row}
                            cell={c.key as FillCell}
                            extras={props.extras}
                            onSave={(patch) => {
                              setActive(null);
                              inline(row.id, patch);
                            }}
                            onCancel={() => setActive(null)}
                            onOpenRow={() => {
                              setActive(null);
                              props.onOpenRow(row.id);
                            }}
                          />
                        </td>
                      );
                    }
                    return (
                      <td
                        key={c.key}
                        data-cell={c.key}
                        style={formatStyle(row.formats?.[c.key as FillCell])}
                        className={`cell ${c.center ? "text-center" : ""} ${fillClass(row, c.key as FillCell)} ${inline ? "editable" : ""} ${formatClass(row.formats?.[c.key as FillCell])} ${
                          props.selected?.has(`${row.id}:${c.key}`) ? "picked" : ""
                        } ${
                          // Room under the text for the buttons and the documents marker.
                          props.extras && (props.extras.canNote || props.extras.canUpload || props.extras.documentsAt(row.id, c.key as FillCell).length) ? "has-marks" : ""
                        }`}
                        title={inline ? "Click to edit" : undefined}
                      >
                        {cellContent(c.key, row, props)}
                        {props.extras && <CellMarks rowId={row.id} cell={c.key as FillCell} extras={props.extras} />}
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

function CardBlock({ title, text, fill, format }: { title: string; text: string; fill: string; format?: CellFormat }) {
  if (!text) return null;
  return (
    <div className={`rounded-lg px-2.5 py-2 ${fill || "bg-raised/70"}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{title}</p>
      <p className={`mt-0.5 whitespace-pre-wrap text-sm leading-relaxed ${formatClass(format)}`} style={formatStyle(format)}>
        <RichText text={text} />
      </p>
    </div>
  );
}

export function SheetCards(props: ViewProps) {
  const { layout, sections } = props;
  const ref = useRef<HTMLDivElement>(null);
  useFlashScroll(props, ref.current, sections);
  const tracker = layout === "tracker";

  return (
    <div ref={ref} className="space-y-5">
      {sections.map((section) => (
        <section key={section.id} aria-label={section.component}>
          <div
            className={`sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-10 -mx-3 mb-2 flex items-center gap-2 border-b border-line bg-page/95 px-3 py-2 backdrop-blur sm:-mx-5 sm:px-5 ${toneOf(props, section) ? `${toneOf(props, section)} tone-heading` : ""}`}
          >
            <h2 className={`min-w-0 flex-1 text-sm font-semibold leading-snug ${toneOf(props, section) ? "tone-name" : ""}`}>
              <RichText text={section.component} />
              <span className="ml-1.5 font-normal text-muted">· {section.rows.length}</span>
            </h2>
            <SectionTools section={section} props={props} align="end" />
          </div>
          {section.rows.length === 0 && (
            <p className="rounded-xl border border-dashed border-line-strong px-3 py-4 text-center text-sm text-muted">
              {emptyText(props.filtered)}
            </p>
          )}
          <ul className="space-y-2.5">
            {section.rows.map((row) => {
              const fill = row.highlight !== "none" ? `hl-${row.highlight}` : "bg-surface";
              return (
                <li key={row.id} data-row={row.id} className="relative">
                  <RowStar row={row} props={props} className="absolute left-2 top-3" />
                  <button
                    type="button"
                    onClick={() => props.onOpenRow(row.id)}
                    className={`${fill} ${toneOf(props, section)} tone-card ${flashClass(props, row)} block w-full rounded-2xl border border-line p-3.5 text-left shadow-sm transition-transform active:scale-[0.99]`}
                  >
                    <div className={`flex min-h-5 flex-wrap items-center gap-1.5 text-xs ${hasStar(props, row) ? "pl-6" : ""}`}>
                      <span className="font-semibold text-muted">#{props.serial.get(row.id)}</span>
                      {row.component && (
                        <span className={`rounded-md px-1.5 py-0.5 font-semibold ${fillClass(row, "component") || "bg-raised"}`}>
                          <RichText text={row.component} />
                        </span>
                      )}
                    </div>
                    {row.task && (
                      <p
                        className={`mt-2 whitespace-pre-wrap text-[15px] leading-snug ${formatClass(row.formats?.task)} ${fillClass(row, "task") ? `${fillClass(row, "task")} -mx-1 rounded px-1` : ""}`}
                        style={formatStyle(row.formats?.task)}
                      >
                        <RichText text={row.task} className={row.text === "normal" ? "font-medium" : `tx-${row.text}`} />
                      </p>
                    )}
                    {tracker && row.responsibility && <p className="mt-1.5 text-xs text-muted">{row.responsibility}</p>}
                    {(row.status || row.nextSteps) && (
                      <div className="mt-2.5 grid gap-2">
                        <CardBlock title={tracker ? "Status" : "Status (as on date)"} text={row.status} fill={fillClass(row, "status")} format={row.formats?.status} />
                        <CardBlock title={tracker ? "Next steps" : "Next step"} text={row.nextSteps} fill={fillClass(row, "nextSteps")} format={row.formats?.nextSteps} />
                      </div>
                    )}
                  </button>
                  {props.extras && <CellChips row={row} layout={layout} extras={props.extras} />}
                  {props.commentColumn && (
                    <div className="mt-1 rounded-xl border border-line bg-surface p-2 empty:hidden">{props.commentColumn(row.id, false)}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
