import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PAGE_SIZES, pageCount, pageNumbers } from "@/lib/paging";

const storageName = (key: string) => `page-size:${key}`;

/**
 * Which page of a list is showing. It goes back to the first when `resetKey` changes (a new filter or search).
 * With `storageKey` the person chooses how many rows a page holds, and that choice is remembered.
 */
export function usePaging(total: number, { size: initial = PAGE_SIZES[0], resetKey = "", storageKey = "" } = {}) {
  const [size, setSizeState] = useState(() => {
    const saved = storageKey ? Number(localStorage.getItem(storageName(storageKey))) : 0;
    return PAGE_SIZES.includes(saved) ? saved : initial;
  });
  const [at, setAt] = useState({ key: resetKey, page: 1 });
  if (at.key !== resetKey) setAt({ key: resetKey, page: 1 });
  const count = pageCount(total, size);
  const page = Math.min(at.key === resetKey ? at.page : 1, count);
  const setPage = useCallback((next: number) => setAt({ key: resetKey, page: next }), [resetKey]);
  const setSize = (next: number) => {
    setSizeState(next);
    setAt({ key: resetKey, page: 1 });
    if (storageKey) localStorage.setItem(storageName(storageKey), String(next));
  };
  return { total, size, page, count, start: (page - 1) * size, setPage, setSize, chooseSize: Boolean(storageKey) };
}

export type Paging = ReturnType<typeof usePaging>;

/** True while the page is being printed, when every row belongs on paper. */
export function usePrinting() {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    // Printing starts as soon as this returns, so the whole list has to be on the page by then.
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
  return printing;
}

const arrow = "inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-raised hover:text-ink disabled:pointer-events-none disabled:opacity-35";

/** The controls under a list. Nothing is shown while everything fits on one page. */
export function Pagination({
  paging,
  noun = "row",
  compact = false,
  className = "",
}: {
  paging: Paging;
  noun?: string;
  /** For a narrow space such as a dropdown: "2 / 3" in place of the page numbers. */
  compact?: boolean;
  className?: string;
}) {
  const { total, size, page, count, start, setPage, setSize, chooseSize } = paging;
  const ref = useRef<HTMLElement>(null);
  if (total <= (chooseSize ? PAGE_SIZES[0] : size)) return null;

  const go = (next: number) => {
    setPage(next);
    // The controls sit under the list, so a new page is read from its top.
    const panel = ref.current?.closest("dialog.sheet");
    const list = ref.current?.parentElement;
    if (panel) panel.scrollTo({ top: 0, behavior: "smooth" });
    else if (list && list.getBoundingClientRect().top < 0) requestAnimationFrame(() => list.scrollIntoView({ block: "start", behavior: "smooth" }));
  };

  return (
    <nav ref={ref} aria-label={`Pages of ${noun}s`} className={`no-print flex flex-wrap items-center justify-center gap-x-4 gap-y-2 sm:justify-between ${className}`}>
      <p className="text-sm text-muted" aria-live="polite">
        <span className="font-semibold tabular-nums text-ink">
          {start + 1}–{Math.min(start + size, total)}
        </span>{" "}
        of <span className="tabular-nums">{total}</span> {noun}s
      </p>

      <div className="flex flex-wrap items-center justify-center gap-3">
        {chooseSize && (
          <label className="flex items-center gap-2 text-sm text-muted">
            Per page
            <select className="h-9 rounded-lg border border-line bg-surface px-2 text-sm font-medium text-ink" value={size} onChange={(event) => setSize(Number(event.target.value))}>
              {PAGE_SIZES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        )}
        {count > 1 && (
          <div className="flex items-center gap-1 rounded-xl border border-line bg-surface p-1 shadow-sm">
            <button type="button" className={arrow} disabled={page === 1} onClick={() => go(page - 1)} aria-label="Previous page">
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </button>
            <ul className={`hidden items-center gap-1 ${compact ? "" : "sm:flex"}`}>
              {pageNumbers(page, count).map((number, i) => (
                <li key={number === "gap" ? `gap-${i}` : number}>
                  {number === "gap" ? (
                    <span aria-hidden className="inline-flex h-9 w-7 items-center justify-center text-sm text-muted">
                      …
                    </span>
                  ) : (
                    <button
                      type="button"
                      aria-current={number === page ? "page" : undefined}
                      aria-label={`Page ${number}`}
                      onClick={() => go(number)}
                      className="inline-flex h-9 min-w-9 items-center justify-center rounded-lg px-2 text-sm font-semibold tabular-nums text-muted transition-colors hover:bg-raised hover:text-ink aria-[current=page]:bg-accent aria-[current=page]:text-on-accent"
                    >
                      {number}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <span className={`px-2 text-sm font-medium tabular-nums ${compact ? "" : "sm:hidden"}`}>
              {page} / {count}
            </span>
            <button type="button" className={arrow} disabled={page === count} onClick={() => go(page + 1)} aria-label="Next page">
              <ChevronRight className="h-4 w-4" aria-hidden />
            </button>
          </div>
        )}
      </div>
    </nav>
  );
}
