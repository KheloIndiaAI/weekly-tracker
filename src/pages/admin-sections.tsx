import { useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { FollowupSheet } from "@/components/followup-sheet";
import { FollowupLabel, ItemCard, STALE_DAYS, TimelineChip, UpdatedLabel } from "@/components/item-card";
import { Empty, PmuBadge, PriorityChip, Segmented } from "@/components/ui";
import { setQuery, navigate } from "@/lib/router";
import { byUrgency, daysSinceUpdate, sectionsOf, type TrackedItem } from "@/lib/tracking";
import { PMU_IDS, PMUS, type PmuId } from "@/lib/users";
import type { AdminPageProps } from "./admin";

type Filter = "all" | "overdue" | "soon" | "none" | "open" | "done" | "quiet";
type Order = "urgency" | "sheet";

const FILTERS: { id: Filter; label: string; keep: (item: TrackedItem, today: string) => boolean }[] = [
  { id: "all", label: "All", keep: () => true },
  { id: "overdue", label: "Overdue", keep: (i) => !i.done && i.tone === "overdue" },
  { id: "soon", label: "Due in 3 days", keep: (i) => !i.done && i.tone === "soon" },
  { id: "none", label: "No timeline", keep: (i) => !i.done && i.tone === "none" },
  { id: "quiet", label: `No update for ${STALE_DAYS}+ days`, keep: (i, today) => !i.done && (daysSinceUpdate(i, today) ?? 0) >= STALE_DAYS },
  { id: "open", label: "Open", keep: (i) => !i.done },
  { id: "done", label: "Done", keep: (i) => i.done },
];

const clamp = "line-clamp-4 whitespace-pre-line";
const plain = (text: string) => text.replace(/\*\*/g, "");

export function SectionsPage({ data }: AdminPageProps) {
  const { items, today } = data;
  const params = new URLSearchParams(window.location.search);
  const [pmu, setPmu] = useState<PmuId | "all">("all");
  const [picked, setPicked] = useState<string | null>(params.get("s"));
  const [filter, setFilter] = useState<Filter>(() => (FILTERS.some((f) => f.id === params.get("filter")) ? (params.get("filter") as Filter) : "all"));
  const [order, setOrder] = useState<Order>("urgency");
  const [open, setOpen] = useState<string | null>(null);
  const openItem = items.find((i) => i.key === open);

  const sections = useMemo(() => sectionsOf(items).filter((s) => pmu === "all" || s.pmu === pmu), [items, pmu]);
  const current = sections.find((s) => s.key === picked) ?? sections[0];

  useEffect(() => {
    if (current && picked !== current.key) setPicked(current.key);
  }, [current, picked]);

  const inSection = useMemo(() => (current ? items.filter((i) => `${i.pmu}:${i.sectionId}` === current.key) : []), [items, current]);
  const rows = useMemo(() => {
    const keep = FILTERS.find((f) => f.id === filter)!.keep;
    const list = inSection.filter((i) => keep(i, today));
    return order === "urgency" ? [...list].sort(byUrgency) : list;
  }, [inSection, filter, order, today]);

  const tracker = current ? PMUS[current.pmu].layout === "tracker" : false;

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Sections</h1>
        <p className="text-sm text-muted">Every section of every PMU as its own sheet, with each item&apos;s timeline and follow-up. The most pressing items come first.</p>
      </header>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="PMU">
        {(["all", ...PMU_IDS] as const).map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={pmu === id}
            onClick={() => setPmu(id)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-sm font-medium text-muted aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent-ink"
          >
            {id !== "all" && <PmuBadge pmu={id} size="sm" />}
            {id === "all" ? "All PMUs" : PMUS[id].name}
          </button>
        ))}
      </div>

      {sections.length === 0 ? (
        <Empty title="No sheets yet">Once a PMU has a sheet, each of its sections appears here as its own tab.</Empty>
      ) : (
        <>
          <div role="tablist" aria-label="Sections" className="-mx-3 flex gap-1.5 overflow-x-auto border-b border-line px-3 sm:mx-0 sm:px-0">
            {sections.map((s) => (
              <button
                key={s.key}
                type="button"
                role="tab"
                aria-selected={current?.key === s.key}
                onClick={() => {
                  setPicked(s.key);
                  setQuery("s", s.key);
                }}
                className="-mb-px inline-flex min-h-11 max-w-64 shrink-0 items-center gap-2 border-b-2 border-transparent px-3 text-sm font-medium text-muted transition-colors hover:text-ink aria-selected:border-accent aria-selected:text-ink"
              >
                <PmuBadge pmu={s.pmu} size="sm" />
                <span className="truncate">{s.section}</span>
                <span className="rounded-full bg-raised px-1.5 text-xs leading-5 tabular-nums">{s.total}</span>
                {s.overdue > 0 && <span className="rounded-full bg-danger-soft px-1.5 text-xs font-bold leading-5 tabular-nums text-danger" title={`${s.overdue} overdue`}>{s.overdue}</span>}
              </button>
            ))}
          </div>

          {current && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter">
                {FILTERS.map((f) => {
                  const count = inSection.filter((i) => f.keep(i, today)).length;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={filter === f.id}
                      onClick={() => {
                        setFilter(f.id);
                        setQuery("filter", f.id === "all" ? null : f.id);
                      }}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-sm font-medium text-muted aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent-ink"
                    >
                      {f.label}
                      <span className="rounded-full bg-raised px-1.5 text-xs leading-5 tabular-nums text-ink">{count}</span>
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2">
                <Segmented<Order>
                  label="Order"
                  value={order}
                  onChange={setOrder}
                  options={[
                    { value: "urgency", label: "Most urgent first" },
                    { value: "sheet", label: "Sheet order" },
                  ]}
                />
                <a
                  href={`/${current.pmu}`}
                  onClick={(event) => {
                    event.preventDefault();
                    navigate(`/${current.pmu}`);
                  }}
                  className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-accent-ink underline underline-offset-2"
                >
                  <ExternalLink className="h-4 w-4" aria-hidden /> {PMUS[current.pmu].name}&apos;s sheet
                </a>
              </div>
            </div>
          )}

          {rows.length === 0 ? (
            <Empty title="Nothing matches">Try another filter.</Empty>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 md:hidden">
                {rows.map((item) => (
                  <ItemCard key={item.key} item={item} today={today} showSection={false} onOpen={() => setOpen(item.key)} />
                ))}
              </div>

              <div className="hidden overflow-x-auto rounded-2xl border border-line bg-surface shadow-sm md:block">
                <table className="w-full min-w-[60rem] table-fixed border-collapse text-sm">
                  <thead>
                    <tr className="bg-raised text-left text-xs font-semibold uppercase tracking-wide text-muted">
                      <th className="w-12 px-3 py-2.5">#</th>
                      <th className={`${tracker ? "w-[19%]" : "w-[24%]"} px-3 py-2.5`}>{tracker ? "Task" : "Activity"}</th>
                      {tracker && <th className="w-[13%] px-3 py-2.5">Owner / responsibility</th>}
                      {tracker && <th className="w-[84px] px-3 py-2.5">Priority</th>}
                      <th className="w-[116px] px-3 py-2.5">Timeline</th>
                      <th className={`${tracker ? "w-[18%]" : "w-[24%]"} px-3 py-2.5`}>Status</th>
                      <th className={`${tracker ? "w-[15%]" : "w-[20%]"} px-3 py-2.5`}>Next steps</th>
                      <th className="w-[17%] px-3 py-2.5">Updates and follow-up</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((item) => (
                      <tr key={item.key} className="cursor-pointer border-t border-line align-top hover:bg-raised/50" onClick={() => setOpen(item.key)}>
                        <td className="px-3 py-3 text-muted tabular-nums">{item.serial}</td>
                        <td className="px-3 py-3">
                          <button type="button" className="text-left font-medium hover:underline" onClick={() => setOpen(item.key)}>
                            {item.title || "(untitled)"}
                          </button>
                          {item.detail && <p className="mt-0.5 line-clamp-3 text-xs text-muted">{item.detail}</p>}
                        </td>
                        {tracker && <td className="px-3 py-3 text-xs text-muted">{[item.owner, item.responsibility].filter(Boolean).join(" · ")}</td>}
                        {tracker && (
                          <td className="px-3 py-3">
                            <PriorityChip priority={item.priority} />
                          </td>
                        )}
                        <td className="px-3 py-3">
                          <TimelineChip item={item} />
                          {item.due && !item.done && <p className="mt-1 text-xs text-muted">{item.due.split("-").reverse().join("-")}</p>}
                        </td>
                        <td className="px-3 py-3">
                          <div className={clamp}>{plain(item.status)}</div>
                        </td>
                        <td className="px-3 py-3">
                          <div className={clamp}>{plain(item.nextSteps)}</div>
                        </td>
                        <td className="px-3 py-3 text-xs leading-5">
                          <UpdatedLabel item={item} today={today} />
                          <br />
                          <FollowupLabel item={item} today={today} />
                          {item.follow?.note && <p className="mt-1 line-clamp-2 text-accent-ink">{item.follow.note}</p>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}

      {openItem && <FollowupSheet item={openItem} today={today} onSaved={data.saveFollowup} onClose={() => setOpen(null)} />}
    </div>
  );
}
