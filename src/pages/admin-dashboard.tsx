import { useState } from "react";
import { FollowupSheet } from "@/components/followup-sheet";
import { Pagination, usePaging } from "@/components/pagination";
import { StarButton } from "@/components/priority";
import { useToast } from "@/components/toast";
import { card, PmuBadge } from "@/components/ui";
import { navigate } from "@/lib/router";
import { sectionsOf, type TrackedItem } from "@/lib/tracking";
import { PMUS } from "@/lib/users";
import type { AdminPageProps } from "./admin";

export function DashboardPage({ data }: AdminPageProps) {
  const { items, starred, today } = data;
  const { fail } = useToast();
  const priorities = items.filter((i) => starred.has(i.key));
  const [open, setOpen] = useState<string | null>(null);
  const openItem: TrackedItem | undefined = items.find((i) => i.key === open);
  const sections = sectionsOf(items);
  const priorityPaging = usePaging(priorities.length);
  const sectionPaging = usePaging(sections.length);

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
          <ul className={`${card} divide-y divide-line overflow-hidden`}>
            {priorities.slice(priorityPaging.start, priorityPaging.start + priorityPaging.size).map((item) => (
              <li key={item.key} className="flex items-start gap-1 px-2 hover:bg-raised/60">
                <StarButton marked task={item.title} onToggle={() => void data.toggleStar(item).catch(fail)} className="mt-2.5" />
                <button type="button" onClick={() => setOpen(item.key)} className="flex min-w-0 flex-1 items-start gap-3 py-3 pr-1.5 text-left">
                  <PmuBadge pmu={item.pmu} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{item.title || "(untitled)"}</span>
                    <span className="block truncate text-xs text-muted">
                      {PMUS[item.pmu].name} · {item.section}
                      {item.status ? ` · ${item.status.replace(/\*\*/g, "").replace(/\s+/g, " ").slice(0, 90)}` : ""}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <Pagination paging={priorityPaging} noun="priority" className="mt-3" />
      </section>

      <section aria-labelledby="glance" className="scroll-mt-20">
        <h2 id="glance" className="mb-2 text-lg font-semibold">
          Sections at a glance
        </h2>
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full min-w-[26rem] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs font-semibold uppercase tracking-wide text-muted">
                <th className="px-3.5 py-2.5">Section</th>
                <th className="px-2 py-2.5 text-right">Items</th>
                <th className="px-2 py-2.5 text-right">Open</th>
                <th className="px-3.5 py-2.5 text-right">Done</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {sections.slice(sectionPaging.start, sectionPaging.start + sectionPaging.size).map((s) => (
                <tr
                  key={s.key}
                  tabIndex={0}
                  role="link"
                  className="cursor-pointer hover:bg-raised/60"
                  onClick={() => navigate(`/overview/sections?s=${encodeURIComponent(s.key)}`)}
                  onKeyDown={(event) => event.key === "Enter" && navigate(`/overview/sections?s=${encodeURIComponent(s.key)}`)}
                >
                  <td className="px-3.5 py-2.5">
                    <span className="flex items-center gap-2">
                      <PmuBadge pmu={s.pmu} size="sm" />
                      <span className="font-medium">{s.section}</span>
                    </span>
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{s.total}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{s.total - s.done}</td>
                  <td className="px-3.5 py-2.5 text-right tabular-nums text-good">{s.done}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination paging={sectionPaging} noun="section" className="mt-3" />
      </section>

      {openItem && <FollowupSheet item={openItem} today={today} onSaved={data.saveFollowup} onClose={() => setOpen(null)} />}
    </div>
  );
}
