// One row drawn as a slide: its group as the heading, then description, status, next action and the comment.
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Paperclip } from "lucide-react";
import { InlineCell } from "./inline-cell";
import { RichText } from "./sheet-views";
import type { CellExtras } from "./use-cell-extras";
import { formatClass, formatStyle } from "@/lib/cell-style";
import { cellLabel, contentCells } from "@/lib/cells";
import { COMMENT_LABEL, SLIDE_COLUMNS, SLIDE_LAYOUT, type Box, type Slide } from "@/lib/slides";
import { isDone, type FillCell, type Row, type RowFields } from "@/lib/sheet";
import type { Layout } from "@/lib/users";

export interface SlideEditing {
  /** The box last clicked, which the formatting toolbar acts on. */
  onPick: (rowId: string, cell: FillCell) => void;
  onEditCell: (rowId: string, patch: Partial<RowFields>) => void;
  onRename: (sectionId: string, name: string) => void;
}

const place = ({ x, y, w, h }: Box): CSSProperties => ({ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` });

const fillClass = (row: Row, cell: FillCell) => {
  // A row's colour fills its boxes; the line naming the sub component keeps only a fill of its own.
  const fill = row.fills[cell] ?? (row.highlight !== "none" && cell !== "component" ? row.highlight : null);
  return fill && fill !== "none" ? `hl-${fill}` : "";
};

/** A cell's paperclip: its documents, or, where files can be attached, a button to attach the first. */
function DocChip({
  rowId,
  cell,
  layout,
  docs,
  name = "",
  className = "",
  style,
}: {
  rowId: string;
  cell: FillCell;
  layout: Layout;
  docs: CellExtras;
  /** Says which column, for one that has no box of its own on the slide. */
  name?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const count = docs.documentsAt(rowId, cell).length;
  if (!count && !docs.canUpload) return null;
  const column = cellLabel(layout, cell);
  const what = count ? `${count} ${count === 1 ? "document" : "documents"} on ${column}` : `Attach a document to ${column}`;
  return (
    <button
      type="button"
      className={`no-print slide-doc ${count ? "" : "slide-doc-add"} ${className}`}
      style={style}
      aria-label={what}
      title={what}
      data-keeps-selection
      onClick={(event) => {
        // In a slideshow, a click on the slide turns it.
        event.stopPropagation();
        docs.open(rowId, cell, "documents", event.currentTarget.getBoundingClientRect());
      }}
    >
      <Paperclip aria-hidden />
      {count > 0 && `${count} ${name}`.trim()}
    </button>
  );
}

/** The columns with no box of their own, whose documents are marked beside the sub component. */
const BOXLESS = [
  ["component", "Component"],
  ["responsibility", "Officer"],
] as const;

/** Shrinks the text of a box until all of it shows. */
function useFit(on: boolean, key: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box || !on) return;
    const fit = () => {
      let scale = 1;
      box.style.setProperty("--fit", "1");
      while (box.scrollHeight > box.clientHeight + 1 && scale > 0.35) {
        scale -= 0.05;
        box.style.setProperty("--fit", scale.toFixed(2));
      }
    };
    fit();
    // Measured again once the page's own font has arrived, as it may wrap differently.
    void document.fonts?.ready.then(fit);
    if (typeof ResizeObserver === "undefined") return;
    const watcher = new ResizeObserver(fit);
    watcher.observe(box);
    return () => watcher.disconnect();
  }, [on, key]);
  return ref;
}

/** A row's cell on the slide: it reads like the sheet, and a click writes in it. */
function SlideText({
  row,
  cell,
  box,
  className,
  editing,
  picked,
  fit,
  label,
}: {
  row: Row;
  cell: FillCell;
  box: Box;
  className: string;
  editing?: SlideEditing;
  picked: boolean;
  fit: boolean;
  label: string;
}) {
  const [writing, setWriting] = useState(false);
  const format = row.formats?.[cell];
  const ref = useFit(fit && !writing, `${row[cell]}|${JSON.stringify(format)}|${className}`);
  const look = `slide-part ${className} ${fillClass(row, cell)} ${picked ? "slide-picked" : ""}`;

  if (writing && editing) {
    return (
      <div className={look} style={place(box)} data-keeps-selection>
        <InlineCell
          row={row}
          cell={cell}
          bare="slide-input"
          onSave={(patch) => {
            setWriting(false);
            editing.onEditCell(row.id, patch);
          }}
          onCancel={() => setWriting(false)}
          onOpenRow={() => setWriting(false)}
        />
      </div>
    );
  }
  const content = <RichText text={row[cell]} className={cell === "task" && row.text !== "normal" ? `tx-${row.text}` : ""} />;
  return (
    <div ref={ref} className={`${look} ${formatClass(format)}`} style={{ ...place(box), ...formatStyle(format), fontSize: undefined }}>
      {/* The chosen size is kept apart, so fitting a long text still shrinks it. */}
      <div style={{ fontSize: formatStyle(format)?.fontSize }}>{content}</div>
      {editing && (
        <button
          type="button"
          className="slide-edit"
          aria-label={label}
          title="Click to write"
          data-keeps-selection
          onClick={() => {
            editing.onPick(row.id, cell);
            setWriting(true);
          }}
        />
      )}
    </div>
  );
}

/** The group's name, written over on the slide itself. */
function SlideTitle({ slide, editing, fit }: { slide: Slide; editing?: SlideEditing; fit: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const ref = useFit(fit && draft === null, slide.title);
  if (draft !== null && editing) {
    const commit = () => {
      setDraft(null);
      const name = draft.trim();
      if (!cancelled.current && name && name !== slide.title) editing.onRename(slide.sectionId, name);
    };
    return (
      <div className="slide-part slide-title" style={place(SLIDE_LAYOUT.title)}>
        <textarea
          autoFocus
          className="slide-input text-center"
          aria-label="Slide heading"
          maxLength={300}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
            }
            if (event.key === "Escape") {
              cancelled.current = true;
              setDraft(null);
            }
          }}
        />
      </div>
    );
  }
  return (
    <div ref={ref} className="slide-part slide-title" style={place(SLIDE_LAYOUT.title)}>
      {slide.title}
      {editing && (
        <button
          type="button"
          className="slide-edit"
          aria-label="Edit the slide heading"
          title="Renames the group, for all its slides"
          onClick={() => {
            cancelled.current = false;
            setDraft(slide.title);
          }}
        />
      )}
    </div>
  );
}

export function SlideView({
  slide,
  layout,
  number,
  total,
  footer,
  priority,
  comment,
  editing,
  selected,
  fit = false,
  stacked = false,
  docs,
}: {
  slide: Slide;
  layout: Layout;
  number: number;
  total: number;
  footer: string;
  priority: boolean;
  /** What fills the comment bar. */
  comment: ReactNode;
  editing?: SlideEditing;
  selected?: ReadonlySet<string>;
  /** Shrink long text into its box. Thumbnails just cut it off. */
  fit?: boolean;
  /** One part under another at a readable size, for a phone held upright, where a wide slide's text is too small. */
  stacked?: boolean;
  /** The documents on the row's cells. Left out of thumbnails and paper. */
  docs?: CellExtras;
}) {
  const { row } = slide;
  const picked = (cell: FillCell) => Boolean(editing && selected?.has(`${row.id}:${cell}`));
  // Paperclips beside the sub component need room there, taken from its own line.
  const crowded = docs ? BOXLESS.some(([cell]) => docs.documentsAt(row.id, cell).length) : false;
  const sub = { ...SLIDE_LAYOUT.sub, x: SLIDE_LAYOUT.sub.x + 3.4, w: (crowded ? 50 : SLIDE_LAYOUT.sub.x + SLIDE_LAYOUT.sub.w) - SLIDE_LAYOUT.sub.x - 3.4 };
  const marks = crowded ? { ...SLIDE_LAYOUT.marks, x: 50, w: SLIDE_LAYOUT.marks.x + SLIDE_LAYOUT.marks.w - 50 } : SLIDE_LAYOUT.marks;
  return (
    <div className={`slide ${layout} ${slide.tone ?? ""} ${stacked ? "stacked" : ""}`}>
      <div className="slide-stripe" />
      <SlideTitle key={slide.sectionId} slide={slide} editing={editing} fit={!stacked} />
      <div className="slide-part slide-arrow" style={{ left: `${SLIDE_LAYOUT.sub.x}%`, top: `${SLIDE_LAYOUT.sub.y}%` }} aria-hidden>
        ⇒
      </div>
      <SlideText
        key={`${row.id}:component`}
        row={row}
        cell="component"
        box={sub}
        className="slide-sub"
        editing={editing}
        picked={picked("component")}
        fit={fit && !stacked}
        label="Edit the sub component"
      />
      <div className="slide-part slide-marks" style={place(marks)}>
        {docs &&
          BOXLESS.filter(([cell]) => contentCells(layout).includes(cell)).map(([cell, name]) => (
            // Only the sub component is on the slide to attach to.
            <DocChip key={cell} rowId={row.id} cell={cell} layout={layout} name={name} docs={cell === "component" ? docs : { ...docs, canUpload: false }} />
          ))}
        {priority && <span className="slide-star">★ Priority</span>}
        {isDone(row) && <span className="slide-done">✓ Done</span>}
      </div>
      {SLIDE_COLUMNS.map((column) => (
        <div key={column.cell} className="slide-col">
          <div className="slide-part slide-heading" style={place(column.heading)}>
            {column.label}
          </div>
          <SlideText
            key={`${row.id}:${column.cell}`}
            row={row}
            cell={column.cell}
            box={column.box}
            className={`slide-box ${docs?.documentsAt(row.id, column.cell).length ? "slide-has-docs" : ""}`}
            editing={editing}
            picked={picked(column.cell)}
            fit={fit && !stacked}
            label={`Edit ${column.label.toLowerCase()}`}
          />
          {docs && (
            <DocChip
              rowId={row.id}
              cell={column.cell}
              layout={layout}
              docs={docs}
              className="slide-doc-box"
              style={{ right: `calc(${100 - column.box.x - column.box.w}% + 0.5cqw)`, bottom: `calc(${100 - column.box.y - column.box.h}% + 0.8cqw)` }}
            />
          )}
        </div>
      ))}
      <div className="slide-part slide-comment" style={place(SLIDE_LAYOUT.comment)}>
        <span className="slide-comment-label">{COMMENT_LABEL}:</span>
        <div className="min-w-0 flex-1">{comment}</div>
      </div>
      <div className="slide-part slide-foot" style={place(SLIDE_LAYOUT.footer)}>
        {footer}
      </div>
      <div className="slide-part slide-foot slide-num text-right" style={place(SLIDE_LAYOUT.number)}>
        {number} / {total}
      </div>
    </div>
  );
}
