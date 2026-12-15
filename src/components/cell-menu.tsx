// The sheet's right-click menu, laid out like a spreadsheet's: clipboard, rows, then formatting.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Bold, Italic, Underline, type LucideIcon } from "lucide-react";
import { ALIGNMENTS, HIGHLIGHT_LABEL, HIGHLIGHTS, type CellFormat, type Highlight } from "@/lib/sheet";
import { ALIGN_ICON, COLOURS } from "./sheet-toolbar";

export interface MenuAction {
  label: string;
  icon: LucideIcon;
  /** The key that does the same, shown at the right. */
  keys?: string;
  disabled?: boolean;
  danger?: boolean;
  onClick: () => void;
}

export interface MenuFormatting {
  /** The format of each cell the menu works on, to show what is already on. */
  formats: CellFormat[];
  onFormat: (change: (format: CellFormat) => CellFormat) => void;
  onFill: (fill: Highlight) => void;
}

const iconButton =
  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink hover:bg-raised aria-pressed:bg-accent-soft aria-pressed:text-accent-ink";

export function CellMenu({
  x,
  y,
  title,
  groups,
  formatting,
  onClose,
}: {
  x: number;
  y: number;
  /** What the menu works on, e.g. "3 rows". */
  title: string;
  /** Actions, separated into groups by a line. */
  groups: MenuAction[][];
  formatting?: MenuFormatting;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: x, top: y });

  // Kept inside the window, wherever it was opened.
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    setAt({ left: Math.max(8, Math.min(x, window.innerWidth - box.width - 8)), top: Math.max(8, Math.min(y, window.innerHeight - box.height - 8)) });
    ref.current?.querySelector<HTMLButtonElement>("button[role=menuitem]:not(:disabled)")?.focus({ preventScroll: true });
  }, [x, y]);

  useEffect(() => {
    const outside = (event: Event) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("scroll", outside, true);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("scroll", outside, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  const onKeyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
    const next = items.indexOf(document.activeElement as HTMLButtonElement) + (event.key === "ArrowDown" ? 1 : -1);
    items[(next + items.length) % items.length]?.focus();
  };

  const formats = formatting?.formats ?? [];
  const all = (test: (format: CellFormat) => boolean) => formats.length > 0 && formats.every(test);
  const toggle = (label: string, Icon: LucideIcon, pressed: boolean, change: (format: CellFormat) => CellFormat): ReactNode => (
    <button key={label} type="button" className={iconButton} title={label} aria-label={label} aria-pressed={pressed} onClick={() => formatting?.onFormat(change)}>
      <Icon className="h-4 w-4" aria-hidden />
    </button>
  );
  const bold = all((f) => Boolean(f.bold));
  const italic = all((f) => Boolean(f.italic));
  const underline = all((f) => Boolean(f.underline));

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={title}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
      style={at}
      className="no-print fixed z-50 max-h-[calc(100dvh-1rem)] w-64 overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-xl"
    >
      <p className="px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-muted">{title}</p>
      {groups
        .filter((group) => group.length > 0)
        .map((group, index) => (
          <div key={index} className="border-t border-line py-1">
            {group.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                className={`flex min-h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm enabled:hover:bg-raised disabled:opacity-40 ${item.danger ? "text-danger" : "text-ink"}`}
                onClick={() => {
                  onClose();
                  item.onClick();
                }}
              >
                <item.icon className="h-4 w-4 shrink-0" aria-hidden />
                <span className="flex-1">{item.label}</span>
                {item.keys && <span className="text-xs text-muted">{item.keys}</span>}
              </button>
            ))}
          </div>
        ))}
      {formatting && (
        <div className="space-y-2 border-t border-line px-1.5 py-2">
          <div className="flex items-center gap-0.5">
            {toggle("Bold", Bold, bold, (f) => ({ ...f, bold: !bold }))}
            {toggle("Italic", Italic, italic, (f) => ({ ...f, italic: !italic }))}
            {toggle("Underline", Underline, underline, (f) => ({ ...f, underline: !underline }))}
            <span aria-hidden className="mx-1 h-5 w-px bg-line" />
            {ALIGNMENTS.map((value) => toggle(`Align ${value}`, ALIGN_ICON[value], all((f) => f.align === value), (f) => ({ ...f, align: value })))}
          </div>
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Text colour">
            <span className="w-full text-xs text-muted">Text colour</span>
            <button type="button" className="h-5 rounded border border-line px-1.5 text-[11px] text-ink hover:bg-raised" onClick={() => formatting.onFormat((f) => ({ ...f, color: undefined }))}>
              Auto
            </button>
            {COLOURS.map((value) => (
              <button
                key={value}
                type="button"
                title={value}
                aria-label={`Text colour ${value}`}
                className="h-4 w-4 rounded-full border border-line"
                style={{ background: value }}
                onClick={() => formatting.onFormat((f) => ({ ...f, color: value }))}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Fill colour">
            <span className="w-full text-xs text-muted">Fill colour</span>
            {HIGHLIGHTS.map((value) => (
              <button
                key={value}
                type="button"
                title={HIGHLIGHT_LABEL[value]}
                aria-label={`Fill: ${HIGHLIGHT_LABEL[value]}`}
                className={`relative h-6 w-6 rounded-full border border-line-strong/50 ${value === "none" ? "bg-surface" : `hl-${value}`}`}
                onClick={() => formatting.onFill(value)}
              >
                {value === "none" && <span aria-hidden className="absolute inset-x-1 top-1/2 h-px -rotate-45 bg-line-strong" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
