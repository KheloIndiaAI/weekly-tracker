// The deck shown full screen, one slide at a time, with the keys and clicks a presentation answers to.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, LayoutGrid, Maximize, Minimize, SkipBack, X, ZoomIn, ZoomOut } from "lucide-react";
import { Progress, SlideNumber } from "./slide-nav";
import { stepZoom } from "@/lib/slides";

const NEXT = ["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"];
const BACK = ["ArrowLeft", "ArrowUp", "PageUp", "Backspace"];
/** A sideways drag at least this long, in pixels, turns the slide on a touch screen. */
const SWIPE = 40;
const HIDE_AFTER = 2500;

const button = "inline-flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium text-white hover:bg-white/15 disabled:opacity-35";

export function Slideshow({
  index,
  total,
  narrow = false,
  onGo,
  onClose,
  thumb,
  children,
}: {
  index: number;
  total: number;
  /** A phone held upright: the slide is stacked and scrolled, so there is nothing to zoom. */
  narrow?: boolean;
  onGo: (index: number) => void;
  onClose: () => void;
  /** A small picture of any slide, for the overview. */
  thumb: (index: number) => ReactNode;
  /** The slide on show. */
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [overview, setOverview] = useState(false);
  const [full, setFull] = useState(false);
  const [bar, setBar] = useState(true);
  const timer = useRef(0);
  const touch = useRef<number | null>(null);
  /** Digits typed so far: a number then Enter goes to that slide. */
  const typed = useRef("");
  /** Set while the full screen button is leaving full screen, so that doesn't end the show. */
  const leaving = useRef(false);
  /** Set when a press on the slide was only to close the box of documents, so it doesn't turn the slide too. */
  const dismissing = useRef(false);

  const go = useCallback(
    (to: number) => {
      setOverview(false);
      onGo(Math.max(0, Math.min(total - 1, to)));
    },
    [onGo, total]
  );

  const wake = useCallback(() => {
    setBar(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setBar(false), HIDE_AFTER);
  }, []);
  useEffect(() => {
    wake();
    return () => window.clearTimeout(timer.current);
  }, [wake]);

  // The browser's own full screen, where it has one. Leaving it with Esc ends the show.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const root = ref.current;
    root?.focus();
    const onChange = () => {
      const on = Boolean(document.fullscreenElement);
      setFull(on);
      if (on) return;
      if (leaving.current) leaving.current = false;
      // Opening a document leaves full screen; the show waits for the reader to come back.
      else if (!document.querySelector("[data-cell-popup]")) close.current();
    };
    document.addEventListener("fullscreenchange", onChange);
    void root?.requestFullscreen?.().catch(() => {});
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
  }, []);

  const toggleFull = useCallback(() => {
    if (document.fullscreenElement) {
      leaving.current = true;
      void document.exitFullscreen().catch(() => (leaving.current = false));
    } else void ref.current?.requestFullscreen?.().catch(() => {});
  }, []);

  // Listens first, so the sheet's own shortcuts stay quiet behind the show.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // An open box of documents takes its own keys, such as Esc to close it.
      if (document.querySelector("[data-cell-popup]")) return;
      const tag = (event.target as Element).tagName;
      // The slide number box takes its own keys.
      if (tag === "INPUT") return;
      // A focused button still answers to Enter and Space itself.
      if ((event.key === "Enter" || event.key === " ") && tag === "BUTTON") return;
      event.stopPropagation();
      const key = event.key.toLowerCase();
      if (/^\d$/.test(event.key)) typed.current += event.key;
      else if (event.key === "Enter" && typed.current) {
        go(Number(typed.current) - 1);
        typed.current = "";
      } else {
        typed.current = "";
        if (NEXT.includes(event.key)) go(index + 1);
        else if (BACK.includes(event.key)) go(index - 1);
        else if (event.key === "Home") go(0);
        else if (event.key === "End") go(total - 1);
        else if (event.key === "Escape") overview ? setOverview(false) : close.current();
        else if (key === "g") setOverview((on) => !on);
        else if (key === "f") toggleFull();
        else if (event.key === "+" || event.key === "=") setZoom((now) => stepZoom(now, 1));
        else if (event.key === "-") setZoom((now) => stepZoom(now, -1));
        else return;
      }
      wake();
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [go, index, total, overview, toggleFull, wake]);

  return createPortal(
    <div
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Slideshow"
      data-popup-host
      className={`no-print fixed inset-0 z-[60] flex flex-col bg-black outline-none ${bar ? "" : "cursor-none"}`}
      onMouseMove={wake}
      onTouchStart={(event) => {
        wake();
        touch.current = event.touches[0].clientX;
      }}
      onTouchEnd={(event) => {
        const from = touch.current;
        touch.current = null;
        // A zoomed slide is dragged about, not turned.
        if (from === null || zoom > 1 || overview) return;
        const moved = event.changedTouches[0].clientX - from;
        if (Math.abs(moved) < SWIPE) return;
        event.preventDefault();
        go(index + (moved < 0 ? 1 : -1));
      }}
    >
      {overview ? (
        <div className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(220px,1fr))] content-start gap-4 overflow-auto p-6 pb-24 max-md:grid-cols-2 max-md:gap-2 max-md:p-2 max-md:pb-24">
          {Array.from({ length: total }, (_, i) => (
            <div key={i} className={`relative rounded-lg border-2 ${i === index ? "border-accent" : "border-transparent"}`}>
              {thumb(i)}
              <button type="button" className="absolute inset-0 rounded-lg" aria-label={`Go to slide ${i + 1}`} onClick={() => go(i)} />
            </div>
          ))}
        </div>
      ) : (
        // The child's auto margins centre it, and still let a zoomed slide be scrolled to every edge.
        <div className={`flex min-h-0 flex-1 overflow-auto ${narrow ? "p-2 pb-20" : ""}`}>
          <div className="m-auto shrink-0" style={{ width: narrow ? "100%" : `calc(min(100vw, 177.78dvh) * ${zoom})` }}
            onPointerDownCapture={() => (dismissing.current = document.querySelector("[data-cell-popup]") !== null)}
            onClick={() => !dismissing.current && zoom <= 1 && go(index + 1)}
          >
            {children}
          </div>
        </div>
      )}

      <div className="absolute inset-x-0 bottom-0">
        <Progress index={index} total={total} className="bg-white/15" />
      </div>
      <div
        className={`absolute bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-1/2 flex w-max max-w-[calc(100vw-1rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-xl bg-neutral-800/90 p-1 text-white transition-opacity focus-within:opacity-100 ${bar ? "opacity-100" : "opacity-0"}`}
      >
        <button type="button" className={button} title="From the start (Home)" aria-label="From the start" onClick={() => go(0)}>
          <SkipBack className="h-4 w-4" aria-hidden />
        </button>
        <button type="button" className={button} disabled={index === 0} title="Previous (←)" aria-label="Previous slide" onClick={() => go(index - 1)}>
          <ChevronLeft className="h-5 w-5" aria-hidden />
        </button>
        <SlideNumber index={index} total={total} onGo={go} className="border-white/25 bg-transparent text-white" />
        <button type="button" className={button} disabled={index >= total - 1} title="Next (→)" aria-label="Next slide" onClick={() => go(index + 1)}>
          <ChevronRight className="h-5 w-5" aria-hidden />
        </button>
        <button type="button" className={button} aria-pressed={overview} title="All slides (G)" aria-label="All slides" onClick={() => setOverview((on) => !on)}>
          <LayoutGrid className="h-4 w-4" aria-hidden />
        </button>
        {!narrow && (
          <>
            <button type="button" className={button} disabled={stepZoom(zoom, -1) === zoom} title="Zoom out (−)" aria-label="Zoom out" onClick={() => setZoom(stepZoom(zoom, -1))}>
          <ZoomOut className="h-4 w-4" aria-hidden />
        </button>
        <button type="button" className={`${button} min-w-14 tabular-nums`} title="Fit to the screen" onClick={() => setZoom(1)}>
          {zoom === 1 ? "Fit" : `${Math.round(zoom * 100)}%`}
        </button>
        <button type="button" className={button} disabled={stepZoom(zoom, 1) === zoom} title="Zoom in (+)" aria-label="Zoom in" onClick={() => setZoom(stepZoom(zoom, 1))}>
          <ZoomIn className="h-4 w-4" aria-hidden />
        </button>
          </>
        )}
        <button type="button" className={button} title={full ? "Leave full screen (F)" : "Full screen (F)"} aria-label={full ? "Leave full screen" : "Full screen"} onClick={toggleFull}>
          {full ? <Minimize className="h-4 w-4" aria-hidden /> : <Maximize className="h-4 w-4" aria-hidden />}
        </button>
        <button type="button" className={button} title="End the show (Esc)" onClick={onClose}>
          <X className="h-4 w-4" aria-hidden /> End
        </button>
      </div>
    </div>,
    document.body
  );
}
