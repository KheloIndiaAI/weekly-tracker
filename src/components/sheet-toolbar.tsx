// The sheet's formatting toolbar, with the same tools as the engagement schedule's. It works on the picked cells.
import { useState, type ReactNode } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Baseline,
  BetweenHorizontalStart,
  Bold,
  CircleCheck,
  Italic,
  Maximize2,
  PaintBucket,
  Redo2,
  RemoveFormatting,
  SquareDashedMousePointer,
  Trash2,
  Underline,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import {
  ALIGNMENTS,
  FONT_SIZES,
  HIGHLIGHT_LABEL,
  HIGHLIGHTS,
  SHEET_FONTS,
  stepSize,
  type CellFormat,
  type FillCell,
  type Highlight,
  type Row,
  type SheetFont,
} from "@/lib/sheet";

/** Text colours that read on both the light and the dark sheet. */
export const COLOURS = ["#c00000", "#ff0000", "#e26b0a", "#bf8f00", "#00954a", "#00897b", "#0070c0", "#2f5496", "#7030a0", "#c2185b", "#7f7f7f"];

export const ALIGN_ICON = { left: AlignLeft, center: AlignCenter, right: AlignRight };

function Tool({
  icon: Icon,
  label,
  pressed,
  bar,
  ...props
}: {
  icon: LucideIcon;
  label: string;
  pressed?: boolean;
  /** The colour shown under the icon. */
  bar?: string;
  disabled?: boolean;
  onClick: () => void;
  "aria-expanded"?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      className="relative inline-flex h-9 w-8 shrink-0 items-center justify-center rounded-md text-ink transition-colors enabled:hover:bg-raised disabled:opacity-35 aria-expanded:bg-accent-soft aria-pressed:bg-accent-soft aria-pressed:text-accent-ink"
      {...props}
    >
      <Icon className="h-4 w-4" aria-hidden />
      {bar !== undefined && <span aria-hidden className="absolute bottom-1 left-2 right-2 h-1 rounded-sm border border-line" style={{ background: bar }} />}
    </button>
  );
}

/** The one text size of the sheet: every cell is sized together, never one by one. */
function TextSize({ size, onChange, className = "" }: { size: number; onChange: (size: number) => void; className?: string }) {
  const step = (change: 1 | -1) => (
    <button
      type="button"
      title={`${change > 0 ? "Larger" : "Smaller"} text in all cells`}
      aria-label={`${change > 0 ? "Larger" : "Smaller"} text in all cells`}
      disabled={stepSize(size, change) === size}
      className="inline-flex h-9 w-8 shrink-0 items-center justify-center rounded-md text-sm font-semibold text-ink transition-colors enabled:hover:bg-raised disabled:opacity-35"
      onClick={() => onChange(stepSize(size, change))}
    >
      {change > 0 ? "A+" : "A−"}
    </button>
  );
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5">
      {step(-1)}
      <select aria-label="Text size of all cells" title="Text size of all cells" className={`w-14 ${className}`} value={size} onChange={(event) => onChange(Number(event.target.value))}>
        {!(FONT_SIZES as readonly number[]).includes(size) && <option value={size}>{size}</option>}
        {FONT_SIZES.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
      {step(1)}
    </span>
  );
}

const Group = ({ children }: { children: ReactNode }) => <div className="mr-1 flex shrink-0 items-center gap-0.5 border-r border-line pr-1">{children}</div>;

export function SheetToolbar({
  cells,
  rows,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSelectAll,
  textSize,
  onTextSize,
  onFormat,
  onFill,
  onAddRow,
  onToggleDone,
  onOpenRow,
  onDeleteRows,
}: {
  /** The picked cells. */
  cells: { row: Row; cell: FillCell }[];
  /** How many rows they are in. */
  rows: number;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSelectAll: () => void;
  /** The text size of all the sheet's cells, whatever is picked. */
  textSize: number;
  onTextSize: (size: number) => void;
  /** Gives each picked cell a new format made from its old one. */
  onFormat: (change: (format: CellFormat) => CellFormat) => void;
  onFill: (fill: Highlight) => void;
  onAddRow: () => void;
  onToggleDone: () => void;
  onOpenRow: () => void;
  onDeleteRows: () => void;
}) {
  const [openPanel, setPanel] = useState<"color" | "fill" | null>(null);
  const off = cells.length === 0;
  const panel = off ? null : openPanel;

  /** What every picked cell has, or undefined where they differ. */
  const shared = <T,>(read: (format: CellFormat) => T): T | undefined => {
    const values = cells.map(({ row, cell }) => read(row.formats?.[cell] ?? {}));
    return values.every((value) => value === values[0]) ? values[0] : undefined;
  };
  const font = shared((f) => f.font);
  const bold = !off && shared((f) => Boolean(f.bold)) === true;
  const italic = !off && shared((f) => Boolean(f.italic)) === true;
  const underline = !off && shared((f) => Boolean(f.underline)) === true;
  const align = off ? undefined : shared((f) => f.align);
  const color = off ? undefined : shared((f) => f.color);
  const done = rows > 0 && cells.every(({ row }) => row.highlight === "green");

  const setColor = (value: string | undefined) => {
    onFormat((f) => ({ ...f, color: value }));
    setPanel(null);
  };
  const select = "h-9 shrink-0 rounded-md border border-line bg-transparent px-1 text-sm text-ink enabled:hover:bg-raised disabled:opacity-35";


  return (
    // Stuck under the app bar with an opaque, square backing, so rows scrolling past never show through the rounded corners.
    <div className="no-print sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 bg-page">
      <div
        role="toolbar"
        aria-label="Formatting"
        // Pressing a button must not take the cursor out of the cell being typed in.
        onMouseDown={(event) => {
          if (!(event.target as HTMLElement).closest("select, input")) event.preventDefault();
        }}
        className="rounded-xl border border-line bg-surface shadow-sm"
      >
        <div className="no-scrollbar flex h-[50px] items-center overflow-x-auto px-1.5">
          <Group>
            <Tool icon={Undo2} label="Undo (Ctrl + Z)" disabled={!canUndo} onClick={onUndo} />
            <Tool icon={Redo2} label="Redo (Ctrl + Y)" disabled={!canRedo} onClick={onRedo} />
            <Tool icon={SquareDashedMousePointer} label="Select the whole sheet" onClick={onSelectAll} />
          </Group>
          <Group>
            <select
              aria-label="Font"
              title="Font"
              className={`${select} w-28`}
              disabled={off}
              value={font ?? ""}
              onChange={(event) => onFormat((f) => ({ ...f, font: (event.target.value || undefined) as SheetFont | undefined }))}
            >
              <option value="">Sheet font</option>
              {SHEET_FONTS.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </Group>
          <Group>
            <span className="shrink-0 pl-1 pr-1 text-xs font-medium text-muted">All cells</span>
            <TextSize size={textSize} onChange={onTextSize} className={select} />
          </Group>
          <Group>
            <Tool icon={Bold} label="Bold" disabled={off} pressed={bold} onClick={() => onFormat((f) => ({ ...f, bold: !bold }))} />
            <Tool icon={Italic} label="Italic" disabled={off} pressed={italic} onClick={() => onFormat((f) => ({ ...f, italic: !italic }))} />
            <Tool icon={Underline} label="Underline" disabled={off} pressed={underline} onClick={() => onFormat((f) => ({ ...f, underline: !underline }))} />
            <Tool icon={Baseline} label="Text colour" disabled={off} bar={color ?? "transparent"} aria-expanded={panel === "color"} onClick={() => setPanel(panel === "color" ? null : "color")} />
            <Tool icon={PaintBucket} label="Fill colour" disabled={off} aria-expanded={panel === "fill"} onClick={() => setPanel(panel === "fill" ? null : "fill")} />
          </Group>
          <Group>
            {ALIGNMENTS.map((value) => (
              <Tool
                key={value}
                icon={ALIGN_ICON[value]}
                label={`Align ${value}`}
                disabled={off}
                pressed={align === value}
                onClick={() => onFormat((f) => ({ ...f, align: value }))}
              />
            ))}
            <Tool icon={RemoveFormatting} label="Clear formatting" disabled={off} onClick={() => onFormat(() => ({}))} />
          </Group>
          <div className="flex shrink-0 items-center gap-0.5">
            <Tool icon={BetweenHorizontalStart} label="Add a row below" disabled={off} onClick={onAddRow} />
            <Tool icon={CircleCheck} label={done ? "Mark not done" : "Mark done"} disabled={off} pressed={done} onClick={onToggleDone} />
            <Tool icon={Maximize2} label="Open the whole row" disabled={rows !== 1} onClick={onOpenRow} />
            <Tool icon={Trash2} label={rows > 1 ? `Delete ${rows} rows` : "Delete row"} disabled={off} onClick={onDeleteRows} />
          </div>
          <span className="ml-auto shrink-0 pl-3 pr-1 text-xs text-muted" aria-live="polite">
            {off ? "Click a cell to format it" : cells.length > 1 ? `${cells.length} cells` : ""}
          </span>
        </div>

        {panel && (
          <div className="absolute left-2 top-full z-30 mt-1 rounded-xl border border-line bg-surface p-3 shadow-lg" role="group" aria-label={panel === "color" ? "Text colour" : "Fill colour"}>
            {panel === "color" ? (
              <>
                <div className="mb-2 flex items-center justify-between gap-4">
                  <button type="button" className="min-h-9 rounded-md px-2 text-sm text-ink hover:bg-raised" onClick={() => setColor(undefined)}>
                    Sheet colour
                  </button>
                  <label className="flex min-h-9 items-center gap-2 text-sm text-muted">
                    Custom
                    <input
                      type="color"
                      aria-label="Custom text colour"
                      className="h-7 w-9 rounded border border-line bg-transparent"
                      defaultValue={color ?? "#000000"}
                      // React's onChange fires for every shade passed over. This one waits for the choice.
                      ref={(input) => {
                        if (input) input.onchange = () => setColor(input.value);
                      }}
                    />
                  </label>
                </div>
                <div className="grid grid-cols-6 gap-1.5">
                  {COLOURS.map((value) => (
                    <button
                      key={value}
                      type="button"
                      title={value}
                      aria-label={value}
                      aria-pressed={color === value}
                      className="h-7 w-7 rounded-full border border-line aria-pressed:outline-2 aria-pressed:outline-offset-1 aria-pressed:outline-accent"
                      style={{ background: value }}
                      onClick={() => setColor(value)}
                    />
                  ))}
                </div>
              </>
            ) : (
              <div className="grid grid-cols-4 gap-1.5">
                {HIGHLIGHTS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    title={HIGHLIGHT_LABEL[value]}
                    aria-label={HIGHLIGHT_LABEL[value]}
                    className={`relative h-9 w-9 rounded-full border border-line-strong/50 ${value === "none" ? "bg-surface" : `hl-${value}`}`}
                    onClick={() => {
                      onFill(value);
                      setPanel(null);
                    }}
                  >
                    {value === "none" && <span aria-hidden className="absolute inset-x-2 top-1/2 h-px -rotate-45 bg-line-strong" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
