import { useState } from "react";
import { AlertTriangle, ArrowRight, BellRing, CalendarClock, CircleCheckBig, ListChecks, MessageSquare, Siren, TimerOff } from "lucide-react";
import { FollowupSheet } from "@/components/followup-sheet";
import { TimelineChip } from "@/components/item-card";
import { card, PmuBadge } from "@/components/ui";
import { formatDay, relativeTime, weekRange } from "@/lib/dates";
import { navigate } from "@/lib/router";
import { weekStats } from "@/lib/sheet";
import { recentlyUpdated, sectionsOf, type TrackedItem } from "@/lib/tracking";
import { PMUS } from "@/lib/users";
import type { AdminPageProps } from "./admin";

function Stat({ icon, label, value, tone = "" }: { icon: React.ReactNode; label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-xl bg-raised/70 px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted">
        {icon}
        {label}
      </p>
      <p className={`mt-0.5 text-2xl font-semibold tabular-nums ${tone}`}>{value}</p>
    </div>
  );
}

/** A big number that opens the list behind it. */
function Tile({ href, icon, label, value, tone }: { href: string; icon: React.ReactNode; label: string; value: number; tone: string }) {
  return (
    <a
      href={href}
      onClick={(event) => {
        event.preventDefault();
        navigate(href);
      }}
      className={`${card} flex flex-col gap-1 p-3.5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md`}
    >
      <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
        {icon}
        {label}
      </span>
      <span className={`text-3xl font-semibold tabular-nums ${value > 0 ? tone : "text-muted"}`}>{value}</span>
    </a>
  );
}

export function DashboardPage({ data }: AdminPageProps) {
  const { entries, items, lists, today } = data;
  const [open, setOpen] = useState<string | null>(null);
  const openItem: TrackedItem | undefined = items.find((i) => i.key === open);

  const totals = (entries ?? []).reduce(
    (sum, { latest }) => {
      if (!latest) return sum;
      const s = weekStats(latest, today);
      return { total: sum.total + s.total, done: sum.done + s.done };
    },
    { total: 0, done: 0 }
  );
  const openItems = items.filter((i) => !i.done);
  const overdue = openItems.filter((i) => i.tone === "overdue").length;
  const soon = openItems.filter((i) => i.tone === "soon").length;
  const recent = recentlyUpdated(items, 8);
  const sections = sectionsOf(items);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-sm text-muted">
          Latest week of each PMU · {totals.total} items, {totals.done} done · refreshes by itself when a PMU saves
        </p>
      </header>

      <section aria-label="Today" className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Tile href="/overview/followups?tab=daily" icon={<BellRing className="h-3.5 w-3.5" aria-hidden />} label="To chase today" value={lists.daily.length} tone="text-danger" />
        <Tile href="/overview/followups?tab=weekly" icon={<CalendarClock className="h-3.5 w-3.5" aria-hidden />} label="Weekly follow-ups due" value={lists.weekly.length} tone="text-warn" />
        <Tile href="/overview/sections?filter=overdue" icon={<AlertTriangle className="h-3.5 w-3.5" aria-hidden />} label="Overdue" value={overdue} tone="text-danger" />
        <Tile href="/overview/sections?filter=soon" icon={<Siren className="h-3.5 w-3.5" aria-hidden />} label="Due in 3 days" value={soon} tone="text-warn" />
        <Tile href="/overview/followups?tab=none" icon={<TimerOff className="h-3.5 w-3.5" aria-hidden />} label="No timeline" value={lists.noTimeline.length} tone="text-ink" />
      </section>

      <div className="grid gap-4 md:grid-cols-3">
        {(entries ?? []).map(({ pmu, latest, weekCount, openComments }) => {
          const info = PMUS[pmu];
          const stats = latest ? weekStats(latest, today) : null;
          const pct = stats && stats.total ? Math.round((stats.done / stats.total) * 100) : 0;
          const mine = items.filter((i) => i.pmu === pmu);
          const chase = lists.daily.filter((i) => i.pmu === pmu).length;
          return (
            <a
              key={pmu}
              href={`/${pmu}`}
              onClick={(event) => {
                event.preventDefault();
                navigate(`/${pmu}`);
              }}
              className={`${card} group flex flex-col p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md`}
            >
              <div className="flex items-center gap-3">
                <PmuBadge pmu={pmu} size="lg" />
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-semibold">{info.name}</h2>
                  <p className="truncate text-xs text-muted">
                    {latest ? (info.layout === "tracker" ? `Week of ${formatDay(latest.weekOf)}` : weekRange(latest.weekOf)) : "No sheet yet"}
                    {weekCount > 1 ? ` · ${weekCount} weeks kept` : ""}
                  </p>
                </div>
                <ArrowRight className="h-5 w-5 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
              </div>

              {stats ? (
                <>
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <Stat icon={<ListChecks className="h-3.5 w-3.5" aria-hidden />} label="Items" value={stats.total} />
                    <Stat icon={<CircleCheckBig className="h-3.5 w-3.5" aria-hidden />} label="Done" value={stats.done} tone="text-good" />
                    <Stat icon={<BellRing className="h-3.5 w-3.5" aria-hidden />} label="To chase today" value={chase} tone="text-danger" />
                    <Stat icon={<AlertTriangle className="h-3.5 w-3.5" aria-hidden />} label="Overdue" value={mine.filter((i) => !i.done && i.tone === "overdue").length} tone="text-warn" />
                  </div>
                  <div className="mt-4">
                    <div className="flex justify-between text-xs text-muted">
                      <span>Progress</span>
                      <span className="tabular-nums">{pct}%</span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-raised">
                      <div className="h-full rounded-full bg-good transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <p className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-4 text-xs text-muted">
                    <span>
                      Last saved by {latest!.updatedBy}, {relativeTime(latest!.updatedAt)}
                    </span>
                    {openComments > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-warn-soft px-2 py-0.5 font-semibold text-warn">
                        <MessageSquare className="h-3 w-3" aria-hidden /> {openComments} open comment{openComments === 1 ? "" : "s"}
                      </span>
                    )}
                  </p>
                </>
              ) : (
                <p className="mt-4 text-sm text-muted">Open it to import the team’s Excel sheet or start a week.</p>
              )}
            </a>
          );
        })}
      </div>

      <section aria-labelledby="recent">
        <h2 id="recent" className="mb-2 text-lg font-semibold">
          Just updated by the PMUs
        </h2>
        {recent.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line-strong bg-surface px-4 py-6 text-center text-sm text-muted">
            Nothing yet. Each time a PMU saves a change to an item it appears here, newest first.
          </p>
        ) : (
          <ul className={`${card} divide-y divide-line overflow-hidden`}>
            {recent.map((item) => (
              <li key={item.key}>
                <button type="button" onClick={() => setOpen(item.key)} className="flex w-full items-start gap-3 px-3.5 py-3 text-left hover:bg-raised/60">
                  <PmuBadge pmu={item.pmu} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{item.title || "(untitled)"}</span>
                    <span className="block truncate text-xs text-muted">
                      {item.section}
                      {item.status ? ` · ${item.status.replace(/\*\*/g, "").replace(/\s+/g, " ").slice(0, 90)}` : ""}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <TimelineChip item={item} />
                    <span className="text-xs text-muted">{relativeTime(item.updatedAt!)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="glance">
        <h2 id="glance" className="mb-2 text-lg font-semibold">
          Sections at a glance
        </h2>
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full min-w-[34rem] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs font-semibold uppercase tracking-wide text-muted">
                <th className="px-3.5 py-2.5">Section</th>
                <th className="px-2 py-2.5 text-right">Items</th>
                <th className="px-2 py-2.5 text-right">Done</th>
                <th className="px-2 py-2.5 text-right">Overdue</th>
                <th className="px-2 py-2.5 text-right">Due soon</th>
                <th className="px-3.5 py-2.5 text-right">No timeline</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {sections.map((s) => (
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
                  <td className="px-2 py-2.5 text-right tabular-nums text-good">{s.done}</td>
                  <td className={`px-2 py-2.5 text-right tabular-nums ${s.overdue ? "font-semibold text-danger" : "text-muted"}`}>{s.overdue}</td>
                  <td className={`px-2 py-2.5 text-right tabular-nums ${s.dueSoon ? "font-semibold text-warn" : "text-muted"}`}>{s.dueSoon}</td>
                  <td className="px-3.5 py-2.5 text-right tabular-nums text-muted">{s.noTimeline}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {openItem && <FollowupSheet item={openItem} today={today} onSaved={data.saveFollowup} onClose={() => setOpen(null)} />}
    </div>
  );
}
