// The Slides view: thumbnails, the slide being worked on, a grid of them all, the slideshow, and the deck on paper.
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, CircleCheck, CopyPlus, Keyboard, LayoutGrid, PanelLeft, Play, Plus, Star, Trash2, ZoomIn, ZoomOut } from "lucide-react";
import { SlideView, type SlideEditing } from "./slide";
import { Progress, SlideNumber } from "./slide-nav";
import { Slideshow } from "./slideshow";
import { btn, Empty, Menu } from "./ui";
import type { CellExtras } from "./use-cell-extras";
import type { Comment } from "@/lib/comments";
import { commentLine, pickSlides, stepZoom, type Slide } from "@/lib/slides";
import { isDone } from "@/lib/sheet";
import type { DropPlace } from "@/lib/rows";
import { usePhone } from "@/lib/use-phone";
import type { Layout } from "@/lib/users";

/** What a login that may change the sheet can do from the slides. A slide is a row, so these change the sheet. */
export interface DeckEditing extends SlideEditing {
  /** A blank slide after this one, or the first. Returns its row's id. */
  onAdd: (after: Slide | null) => string | null;
  onDuplicate: (rowId: string) => string | null;
  onDelete: (rowId: string) => void;
  onShift: (rowId: string, step: -1 | 1) => void;
  onToggleDone: (rowId: string) => void;
  /** Thumbnails dragged to a new place. */
  onMove: (rowIds: ReadonlySet<string>, place: DropPlace) => void;
}

/** Picking several slides at once, as rows are picked on the sheet. */
export interface SlidePicking {
  rows: ReadonlySet<string>;
  set: (rowIds: ReadonlySet<string>) => void;
  clear: () => void;
}

const tool = `${btn.secondary} !min-h-9 px-2.5 text-sm`;
const step = `${btn.icon} !h-8 !w-8`;
/** Room kept under the slide for its progress bar and Previous / Next, in pixels. */
const FOOT = 52;
/** The slide is never fitted narrower than this, however short the window. */
const LEAST = 420;
const PANEL_KEY = "slide-panel";

const SHORTCUTS: [string, string][] = [
  ["← →  or  Page Up / Down", "Previous, next slide"],
  ["Home / End", "First, last slide"],
  ["P", "Start slideshow"],
  ["G", "All slides"],
  ["+  −  0", "Zoom in, out, fit"],
  ["Ctrl or Shift + click", "Select several slides"],
  ["In the slideshow: F", "Full screen on, off"],
  ["In the slideshow: number, Enter", "Go to that slide"],
  ["Esc", "End the slideshow"],
];

const remembered = (key: string): string | null => {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
};

export function SlideDeck({
  slides,
  layout,
  footer,
  placeKey,
  priorities,
  star,
  comments,
  commentBox,
  docs,
  editing,
  picking,
  selected,
  focusId,
  printing,
  onLeaveSlide,
  actions,
}: {
  slides: Slide[];
  layout: Layout;
  /** The team and week, at the foot of every slide. */
  footer: string;
  /** Under this the slide being looked at is remembered, so coming back finds it. */
  placeKey: string;
  priorities: ReadonlySet<string>;
  /** Stars this login can put on and take off. */
  star?: { locked: ReadonlySet<string>; toggle: (rowId: string) => void };
  comments: Comment[];
  /** The live comment box of a row, for the slide being worked on. Without it the comment just reads. */
  commentBox?: (rowId: string) => ReactNode;
  /** The documents on the cells, for the slide on show. */
  docs?: CellExtras;
  editing?: DeckEditing;
  picking?: SlidePicking;
  selected?: ReadonlySet<string>;
  /** A row asked for from elsewhere, such as a search result. */
  focusId?: string | null;
  printing: boolean;
  /** Another slide is showing, so what was picked on the last one is let go. */
  onLeaveSlide?: () => void;
  /** More to do with the deck, at the right of its buttons. */
  actions?: ReactNode;
}) {
  /** On a phone held upright the slide is stacked, and the controls are trimmed to fit. */
  const narrow = usePhone();
  const [at, setAt] = useState<{ id: string | null; index: number }>(() => ({ id: remembered(placeKey), index: 0 }));
  const [grid, setGrid] = useState(false);
  const [panel, setPanel] = useState(() => localStorage.getItem(PANEL_KEY) !== "hidden");
  const [showing, setShowing] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [room, setRoom] = useState({ width: 960, height: 540 });
  const dragged = useRef<string | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  /** The slide last clicked, which a Shift + click counts from. */
  const anchor = useRef<string | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);

  // The slide is remembered by its row, so it stays put when rows move; a deleted one gives way to its neighbour.
  const found = slides.findIndex((s) => s.row.id === at.id);
  const index = found >= 0 ? found : Math.max(0, Math.min(at.index, slides.length - 1));
  const slide = slides[index];
  useEffect(() => {
    if (found >= 0 && found !== at.index) setAt({ id: at.id, index: found });
  }, [found, at]);
  const shownId = slide?.row.id;
  useEffect(() => {
    try {
      if (shownId) sessionStorage.setItem(placeKey, shownId);
    } catch {
      // Without storage the deck just starts at the first slide next time.
    }
  }, [placeKey, shownId]);

  const go = (to: number) => {
    const next = Math.max(0, Math.min(to, slides.length - 1));
    if (next === index) return;
    anchor.current = null;
    setAt({ id: slides[next]?.row.id ?? null, index: next });
    onLeaveSlide?.();
    docs?.close();
  };

  useEffect(() => {
    const wanted = slides.findIndex((s) => s.row.id === focusId);
    if (wanted >= 0) setAt({ id: focusId!, index: wanted });
  }, [focusId]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Fit" is the largest slide that shows whole, with its Previous and Next, in the window without scrolling.
  useLayoutEffect(() => {
    const area = stage.current;
    if (!area) return;
    const measure = () => {
      const top = area.getBoundingClientRect().top + window.scrollY;
      const width = Math.round(Math.max(LEAST, ((window.innerHeight - top - FOOT) * 16) / 9));
      const height = Math.round((Math.min(width, area.clientWidth || width) * 9) / 16);
      setRoom((now) => (now.width === width && now.height === height ? now : { width, height }));
    };
    measure();
    window.addEventListener("resize", measure);
    const watcher = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    watcher?.observe(document.body);
    return () => {
      window.removeEventListener("resize", measure);
      watcher?.disconnect();
    };
  }, [grid, panel, slides.length > 0]);

  // Keeps the current thumbnail in its column, without moving the page.
  useLayoutEffect(() => {
    const column = strip.current;
    const thumb = column?.children[index] as HTMLElement | undefined;
    if (!column || !thumb) return;
    const top = thumb.offsetTop - column.offsetTop;
    if (top < column.scrollTop) column.scrollTop = top;
    else if (top + thumb.offsetHeight > column.scrollTop + column.clientHeight) column.scrollTop = top + thumb.offsetHeight - column.clientHeight;
  }, [index, grid, panel, room.height]);

  // A box of documents left open doesn't follow into the slideshow, or out of it.
  useEffect(() => {
    docs?.close();
  }, [showing]); // eslint-disable-line react-hooks/exhaustive-deps

  // The keys that work the deck, unless something is being typed or a panel is open.
  useEffect(() => {
    if (showing) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.ctrlKey || event.metaKey || event.altKey || target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (document.querySelector("dialog[open]") || !root.current?.closest(".screen-slides")?.checkVisibility?.()) return;
      const key = event.key.toLowerCase();
      const to = { arrowleft: index - 1, pageup: index - 1, arrowright: index + 1, pagedown: index + 1, home: 0, end: slides.length - 1 }[key];
      if (to !== undefined) go(to);
      else if (key === "p") setShowing(true);
      else if (key === "g") setGrid((on) => !on);
      else if (key === "+" || key === "=") setZoom((now) => stepZoom(now, 1));
      else if (key === "-") setZoom((now) => stepZoom(now, -1));
      else if (key === "0") setZoom(1);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const plain = (rowId: string) => {
    const { text, resolvedBy } = commentLine(comments, rowId);
    return (
      <span className="whitespace-pre-wrap">
        {text}
        {resolvedBy && <span className="slide-resolved"> ✓ Resolved by {resolvedBy}</span>}
      </span>
    );
  };

  const draw = (s: Slide, number: number, extra: { fit?: boolean; live?: boolean; show?: boolean; stacked?: boolean } = {}) => (
    <SlideView
      slide={s}
      layout={layout}
      number={number}
      total={slides.length}
      footer={footer}
      priority={priorities.has(s.row.id)}
      comment={(extra.live && commentBox?.(s.row.id)) || plain(s.row.id)}
      editing={extra.live ? editing : undefined}
      selected={selected}
      fit={extra.fit}
      stacked={extra.stacked}
      // A slideshow only opens what is attached.
      docs={extra.live ? docs : extra.show && docs ? { ...docs, canUpload: false } : undefined}
    />
  );

  const picks = picking?.rows ?? new Set<string>();

  const select = (i: number, keys: { shift: boolean; ctrl: boolean }) => {
    if (!picking || !slide) return;
    const id = slides[i].row.id;
    const from = keys.shift ? (picks.size && anchor.current) || slide.row.id : id;
    anchor.current = keys.shift ? from : id;
    picking.set(pickSlides(slides.map((s) => s.row.id), picks, from, id, keys));
  };

  /** A plain click goes to the slide; with Ctrl or Shift it picks, as in any list of files. */
  const clickThumb = (event: MouseEvent, i: number) => {
    const id = slides[i].row.id;
    const keys = { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey };
    if (!picking || (!keys.shift && !keys.ctrl)) {
      picking?.clear();
      go(i);
      anchor.current = id;
      setGrid(false);
      return;
    }
    // The slide on show joins a first Ctrl + click only if it was itself clicked.
    if (!keys.shift && picks.size === 0 && anchor.current === slide?.row.id && anchor.current !== id) {
      picking.set(new Set([anchor.current, id]));
      anchor.current = id;
      return;
    }
    select(i, keys);
  };

  const thumbnail = (s: Slide, i: number) => {
    const id = s.row.id;
    const marked = priorities.has(id);
    const done = isDone(s.row);
    return (
      <div
        key={id}
        className={`slide-thumb ${i === index ? "slide-thumb-on" : ""} ${picks.has(id) ? "slide-thumb-picked" : ""}`}
        draggable={Boolean(editing)}
        onDragStart={(event) => {
          dragged.current = id;
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", id);
        }}
        onDragOver={(event) => {
          if (dragged.current) event.preventDefault();
        }}
        onDrop={(event) => {
          event.preventDefault();
          const from = slides.findIndex((other) => other.row.id === dragged.current);
          dragged.current = null;
          if (from < 0 || from === i) return;
          // Dragging one of several picked slides takes them all.
          const fromId = slides[from].row.id;
          const ids = picks.has(fromId) ? picks : new Set([fromId]);
          if (!ids.has(id)) editing?.onMove(ids, { sectionId: s.sectionId, rowId: id, after: from < i });
        }}
        onDragEnd={() => (dragged.current = null)}
      >
        <span className="flex w-5 shrink-0 flex-col items-center gap-1 pt-0.5 text-xs tabular-nums text-muted">
          {i + 1}
          {marked && (
            <span title="Priority">
              <Star className="h-4 w-4 fill-current text-warn" role="img" aria-label="Priority" />
            </span>
          )}
          {done && (
            <span title="Done">
              <CircleCheck className="h-4 w-4 text-good" role="img" aria-label="Done" />
            </span>
          )}
        </span>
        <div className="slide-thumb-frame">
          {draw(s, i + 1)}
          <button type="button" className="slide-edit" aria-label={`Slide ${i + 1}`} aria-current={i === index} onClick={(event) => clickThumb(event, i)} />
          {picking && (
            <label className={`slide-check ${picks.size ? "slide-check-on" : ""}`} title="Select this slide">
              <input
                type="checkbox"
                aria-label={`Select slide ${i + 1}`}
                checked={picks.has(id)}
                onChange={(event) => select(i, { shift: (event.nativeEvent as globalThis.MouseEvent).shiftKey, ctrl: true })}
              />
            </label>
          )}
        </div>
      </div>
    );
  };

  if (!slide) {
    return (
      <Empty title="No slides">
        {editing ? (
          <button type="button" className={`${btn.primary} mt-2`} onClick={() => editing.onAdd(null)}>
            <Plus className="h-4 w-4" aria-hidden /> New slide
          </button>
        ) : (
          <p>There is nothing on the sheet to show.</p>
        )}
      </Empty>
    );
  }

  const rowId = slide.row.id;
  const jump = (id: string | null, to: number) => {
    if (id) setAt({ id, index: to });
    onLeaveSlide?.();
    docs?.close();
  };
  /** Says where a move would take the slide, since at the edge of a group it changes group. */
  const moveHint = (step: -1 | 1) => {
    const neighbour = slides[index + step];
    if (!neighbour) return step < 0 ? "Already the first slide" : "Already the last slide";
    return neighbour.sectionId === slide.sectionId
      ? `Put this slide ${step < 0 ? "before" : "after"} slide ${index + step + 1}. Its row moves ${step < 0 ? "up" : "down"} on the sheet too.`
      : `Move this slide into the group “${neighbour.title.replace(/\*\*/g, "")}”`;
  };

  return (
    <>
      {/* The slide is fitted to the window, so the page's usual space below would only add a sliver of scrolling. */}
      <div ref={root} className={`no-print space-y-3 ${grid ? "" : "md:-mb-8"}`}>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className={`${btn.primary} !min-h-9 px-3 text-sm`} title="Start slideshow (P)" onClick={() => setShowing(true)}>
            <Play className="h-4 w-4" aria-hidden /> Start slideshow
          </button>
          <button
            type="button"
            className={`${tool} max-md:hidden`}
            aria-pressed={panel && !grid}
            title={panel ? "Hide the slide panel" : "Show the slide panel"}
            aria-label="Slide panel"
            disabled={grid}
            onClick={() => {
              setPanel(!panel);
              localStorage.setItem(PANEL_KEY, panel ? "hidden" : "shown");
            }}
          >
            <PanelLeft className="h-4 w-4" aria-hidden />
          </button>
          <button type="button" className={tool} aria-pressed={grid} title="All slides (G)" onClick={() => setGrid(!grid)}>
            <LayoutGrid className="h-4 w-4" aria-hidden /> Grid
          </button>
          <div className="max-md:hidden">
          <Menu className={tool} align="left" icon={<Keyboard className="h-4 w-4" aria-hidden />} label={<span className="sr-only">Keyboard shortcuts</span>}>
            {() => (
              <dl className="w-80 max-w-[calc(100vw-3rem)] space-y-1 p-1.5 text-xs">
                {SHORTCUTS.map(([keys, does]) => (
                  <div key={keys} className="flex justify-between gap-3">
                    <dt className="font-semibold">{keys}</dt>
                    <dd className="text-right text-muted">{does}</dd>
                  </div>
                ))}
              </dl>
            )}
          </Menu>
          </div>
          {actions && <div className="ml-auto">{actions}</div>}
          {/* With several picked, the bar at the foot of the screen acts on them instead. */}
          {editing && picks.size === 0 && (
            <div className="ml-auto flex flex-wrap items-center gap-1 max-md:w-full max-md:flex-nowrap max-md:[&>button]:!px-1 max-md:[&>button]:flex-1" data-keeps-selection>
              {star && !isDone(slide.row) && !star.locked.has(rowId) && (
                <button type="button" className={tool} aria-pressed={priorities.has(rowId)} title="Today's priority" aria-label="Today's priority" onClick={() => star.toggle(rowId)}>
                  <Star className={`h-4 w-4 ${priorities.has(rowId) ? "fill-current text-warn" : ""}`} aria-hidden />
                </button>
              )}
              <button type="button" className={tool} aria-pressed={slide.row.highlight === "green"} title={slide.row.highlight === "green" ? "Mark not done" : "Mark done"} aria-label="Done" onClick={() => editing.onToggleDone(rowId)}>
                <CircleCheck className={`h-4 w-4 ${isDone(slide.row) ? "text-good" : ""}`} aria-hidden />
              </button>
              <button type="button" className={tool} disabled={index === 0} title={moveHint(-1)} onClick={() => editing.onShift(rowId, -1)}>
                <ArrowUp className="h-4 w-4" aria-hidden /> <span className="max-md:hidden">Move up</span>
                <span className="md:hidden">Up</span>
              </button>
              <button type="button" className={tool} disabled={index === slides.length - 1} title={moveHint(1)} onClick={() => editing.onShift(rowId, 1)}>
                <ArrowDown className="h-4 w-4" aria-hidden /> <span className="max-md:hidden">Move down</span>
                <span className="md:hidden">Down</span>
              </button>
              <button type="button" className={tool} onClick={() => jump(editing.onAdd(slide), index + 1)}>
                <Plus className="h-4 w-4" aria-hidden /> <span className="max-md:sr-only">New slide</span>
              </button>
              <button type="button" className={tool} title="Duplicate this slide" aria-label="Duplicate this slide" onClick={() => jump(editing.onDuplicate(rowId), index + 1)}>
                <CopyPlus className="h-4 w-4" aria-hidden />
              </button>
              <button type="button" className={tool} title="Delete this slide" aria-label="Delete this slide" onClick={() => editing.onDelete(rowId)}>
                <Trash2 className="h-4 w-4" aria-hidden />
              </button>
            </div>
          )}
        </div>

        {grid ? (
          <div ref={strip} data-keeps-selection className="grid select-none grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3 max-md:grid-cols-2 max-md:gap-2">
            {slides.map(thumbnail)}
          </div>
        ) : (
          <div className="flex items-start gap-3">
            {panel && (
              <div ref={strip} data-keeps-selection className="no-scrollbar flex w-48 shrink-0 select-none flex-col gap-2 overflow-y-auto max-md:hidden" style={{ maxHeight: room.height + FOOT - 12 }}>
                {slides.map(thumbnail)}
              </div>
            )}
            <div ref={stage} className="min-w-0 flex-1">
              <div className={zoom > 1 ? "overflow-auto" : ""} style={zoom > 1 ? { maxHeight: room.height } : undefined}>
                <div key={rowId} className="mx-auto" style={{ width: narrow ? "100%" : `calc(min(100%, ${room.width}px) * ${zoom})` }}>
                  {draw(slide, index + 1, { fit: true, live: true, stacked: narrow })}
                </div>
              </div>
              <div className="mx-auto mt-1.5" style={{ maxWidth: room.width }} data-keeps-selection>
                <Progress index={index} total={slides.length} />
                <div className="flex flex-wrap items-center justify-center gap-x-4">
                  <div className="flex items-center gap-1">
                    <button type="button" className={step} disabled={index === 0} onClick={() => go(index - 1)} title="Previous slide (←)" aria-label="Previous slide">
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <SlideNumber index={index} total={slides.length} onGo={go} className="border-line bg-surface text-ink" />
                    <button type="button" className={step} disabled={index === slides.length - 1} onClick={() => go(index + 1)} title="Next slide (→)" aria-label="Next slide">
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </div>
                  <div className="flex items-center max-md:hidden" role="group" aria-label="Zoom">
                    <button type="button" className={step} disabled={stepZoom(zoom, -1) === zoom} onClick={() => setZoom(stepZoom(zoom, -1))} title="Zoom out (−)" aria-label="Zoom out">
                      <ZoomOut className="h-4 w-4" />
                    </button>
                    <button type="button" className={`${btn.ghost} !min-h-8 min-w-14 px-1 text-sm tabular-nums`} title="Fit to the window (0)" onClick={() => setZoom(1)}>
                      {zoom === 1 ? "Fit" : `${Math.round(zoom * 100)}%`}
                    </button>
                    <button type="button" className={step} disabled={stepZoom(zoom, 1) === zoom} onClick={() => setZoom(stepZoom(zoom, 1))} title="Zoom in (+)" aria-label="Zoom in">
                      <ZoomIn className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {showing && (
        <Slideshow index={index} total={slides.length} narrow={narrow} onGo={go} onClose={() => setShowing(false)} thumb={(i) => draw(slides[i], i + 1)}>
          <div key={rowId}>{draw(slide, index + 1, { fit: true, show: true, stacked: narrow })}</div>
        </Slideshow>
      )}

      {/* Paper gets every slide, one to a page. Laid out off screen first, so long text is fitted before printing. */}
      {printing && (
        <div className="print-slides">
          {slides.map((s, i) => (
            <div key={s.row.id} className="print-slide">
              {draw(s, i + 1, { fit: true })}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
