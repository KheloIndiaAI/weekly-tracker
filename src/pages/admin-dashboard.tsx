import { useState } from "react";
import { CalendarClock, Check } from "lucide-react";
import { FollowupSheet } from "@/components/followup-sheet";
import { FollowupLabel, FollowupNote } from "@/components/item-card";
import { Pagination, usePaging } from "@/components/pagination";
import { StarButton } from "@/components/priority";
import { useToast } from "@/components/toast";
import { btn, card, PmuBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { formatDay } from "@/lib/dates";
import { cadenceOf, nextAfterDone, type Followup, type TrackedItem } from "@/lib/tracking";
import { PMUS } from "@/lib/users";
import type { AdminPageProps } from "./admin";

export function DashboardPage({ data }: AdminPageProps) {
  const { items, starred, today } = data;
  const { show, fail } = useToast();
  const priorities = items.filter((i) => starred.has(i.key));
  const [open, setOpen] = useState<string | null>(null);
  const openItem: TrackedItem | undefined = items.find((i) => i.key === open);
  const [busy, setBusy] = useState<string | null>(null);
  const priorityPaging = usePaging(priorities.length);

  async function followedUp(item: TrackedItem) {
    setBusy(item.key);
    try {
      const next = nextAfterDone(cadenceOf(item), today);
      const { followup } = await api<{ followup: Followup }>(`/api/admin/followups/${item.pmu}/${item.rowId}/done`, "POST", { note: "", nextOn: next });
      data.saveFollowup(followup);
      show(next ? `Followed up. Next: ${formatDay(next, true)}.` : "Marked followed up.");
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
      </header>

      <section aria-labelledby="priorities" className="scroll-mt-20">
        <h2 id="priorities" className="mb-2 text-lg font-semibold">
          Today's priorities <span className="font-normal text-muted">· {priorities.length}</span>
        </h2>
        {priorities.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line-strong bg-surface px-4 py-6 text-center text-sm text-muted">
            Nothing is marked for today. Star a task on a PMU's sheet or in Sections to add it here.
          </p>
        ) : (
          <div className={`${card} overflow-hidden`}>
            <div className="hidden grid-cols-2 border-b border-line bg-raised text-xs font-semibold uppercase tracking-wide text-muted md:grid" aria-hidden>
              <span className="px-3.5 py-2.5">Priority</span>
              <span className="border-l border-line px-3.5 py-2.5">Follow-up</span>
            </div>
            <ul className="divide-y divide-line">
              {priorities.slice(priorityPaging.start, priorityPaging.start + priorityPaging.size).map((item) => (
                <li key={item.key} className="grid grid-cols-1 md:grid-cols-2">
                  <div className="flex items-start gap-1 px-2">
                    <StarButton marked task={item.title} onToggle={() => void data.toggleStar(item).catch(fail)} className="mt-2.5" />
                    <button type="button" onClick={() => setOpen(item.key)} className="flex min-w-0 flex-1 items-start gap-3 py-3 pr-1.5 text-left">
                      <PmuBadge pmu={item.pmu} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-3 font-medium">{item.title || "(untitled)"}</span>
                        <span className="mt-0.5 block text-xs text-muted">
                          {PMUS[item.pmu].name} · {item.section}
                        </span>
                        {item.status && <span className="mt-0.5 line-clamp-2 text-xs text-muted">{item.status.replace(/\*\*/g, "")}</span>}
                      </span>
                    </button>
                  </div>
                  <div className="py-3 pl-11 pr-3.5 text-xs leading-5 md:border-l md:border-line md:pl-3.5">
                    <FollowupLabel item={item} today={today} />
                    <FollowupNote item={item} compact />
                    <div className="mt-2 flex flex-wrap gap-2">
                      {cadenceOf(item) !== "off" && (
                        <button type="button" className={`${btn.primary} min-h-9 px-3 text-sm`} disabled={busy === item.key} onClick={() => void followedUp(item)}>
                          <Check className="h-4 w-4" aria-hidden /> Followed up
                        </button>
                      )}
                      <button type="button" className={`${btn.secondary} min-h-9 px-3 text-sm`} onClick={() => setOpen(item.key)}>
                        <CalendarClock className="h-4 w-4" aria-hidden /> Add note or date
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
        <Pagination paging={priorityPaging} noun="priority" className="mt-3" />
      </section>

      {openItem && <FollowupSheet item={openItem} today={today} onSaved={data.saveFollowup} onClose={() => setOpen(null)} />}
    </div>
  );
}
