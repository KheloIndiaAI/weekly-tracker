import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { api } from "@/lib/api";
import { navigate } from "@/lib/router";
import { searchSheets, type SearchHit } from "@/lib/search";
import type { Entry } from "@/lib/tracking";
import { PMUS } from "@/lib/users";
import { openInSheet } from "./item-card";
import { Pagination, usePaging } from "./pagination";
import { btn, field, PmuBadge, Sheet } from "./ui";


function SearchPanel({ onClose }: { onClose: () => void }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Runs after the panel has opened, which would otherwise leave the focus on its close button.
    inputRef.current?.focus();
    let live = true;
    api<{ entries: Entry[] }>("/api/overview")
      .then((data) => live && setEntries(data.entries))
      .catch((err) => live && setError(err instanceof Error ? err.message : "Couldn't load the sheets."));
    return () => {
      live = false;
    };
  }, []);

  const hits = useMemo(() => searchSheets(entries ?? [], query), [entries, query]);
  const paging = usePaging(hits.length, { resetKey: query });
  const open = (hit: SearchHit) => {
    onClose();
    navigate(openInSheet(hit));
  };

  const message = error
    ? error
    : !query.trim()
      ? "Type a task, officer, status or next step."
      : !entries
        ? "Searching…"
        : hits.length === 0
          ? "Nothing matches on the latest sheets."
          : "";

  return (
    <Sheet
      title="Search all sheets"
      subtitle="The latest week of SGM, NSDF and Khelo India."
      onClose={onClose}
      toolbar={
        <div className="relative px-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            ref={inputRef}
            type="search"
            className={`${field} min-h-11 pl-9 text-base`}
            placeholder="Search…"
            aria-label="Search all sheets"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && hits[0] && open(hits[0])}
          />
        </div>
      }
    >
      <p className="text-sm text-muted" aria-live="polite">
        {message || `${hits.length} ${hits.length === 1 ? "row" : "rows"} found`}
      </p>
      <ul className="mt-2 divide-y divide-line">
        {hits.slice(paging.start, paging.start + paging.size).map((hit) => (
          <li key={`${hit.pmu}:${hit.rowId}`}>
            <button type="button" onClick={() => open(hit)} className="flex w-full items-start gap-3 rounded-lg px-2 py-3 text-left hover:bg-raised/60">
              <PmuBadge pmu={hit.pmu} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{hit.title || "(untitled)"}</span>
                <span className="block text-xs text-muted">
                  {PMUS[hit.pmu].name} · {hit.section} · #{hit.serial}
                </span>
                {hit.snippet && hit.snippet !== hit.title && <span className="mt-0.5 block break-words text-sm text-muted">{hit.snippet}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Pagination paging={paging} noun="result" className="mt-3" />
    </Sheet>
  );
}

/** The super admin's search across all three PMUs: a bar on wide screens, an icon where there is no room for one. */
export function GlobalSearch() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="mr-1 hidden min-h-10 w-56 min-w-24 shrink items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm text-muted transition-colors hover:border-line-strong hover:text-ink lg:flex xl:w-80"
        onClick={() => setOpen(true)}
      >
        <Search className="h-4 w-4 shrink-0" aria-hidden />
        <span className="truncate">Search all sheets…</span>
      </button>
      <button type="button" className={`${btn.icon} lg:hidden`} aria-label="Search all sheets" title="Search all sheets" onClick={() => setOpen(true)}>
        <Search className="h-4.5 w-4.5" aria-hidden />
      </button>
      {open && <SearchPanel onClose={() => setOpen(false)} />}
    </>
  );
}
