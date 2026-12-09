import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, CircleCheckBig, ListChecks, MessageSquare, Siren } from "lucide-react";
import { RichText } from "@/components/sheet-views";
import { useToast } from "@/components/toast";
import { card, Empty, PmuBadge, PriorityChip } from "@/components/ui";
import { api } from "@/lib/api";
import { formatDay, formatSheetDate, relativeTime, todayISO, weekRange } from "@/lib/dates";
import { navigate } from "@/lib/router";
import { dueDateOf, dueTone, isDone, serials, weekStats, type Week } from "@/lib/sheet";
import { PMUS, type PmuId } from "@/lib/users";

interface Entry {
  pmu: PmuId;
  weekCount: number;
  latest: Week | null;
  openComments: number;
}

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

export function OverviewPage() {
  const { fail } = useToast();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const today = todayISO();

  useEffect(() => {
    api<{ entries: Entry[] }>("/api/overview")
      .then(({ entries: list }) => setEntries(list))
      .catch((err) => {
        fail(err);
        setEntries([]);
      });
  }, [fail]);

  const attention = useMemo(() => {
    if (!entries) return [];
    return entries.flatMap(({ pmu, latest }) => {
      if (!latest) return [];
      const numbers = serials(latest.sections);
      return latest.sections.flatMap((section) =>
        section.rows
          .filter((row) => !isDone(row) && (dueTone(row, latest.weekOf, today) === "overdue" || (row.priority === "Critical" && dueTone(row, latest.weekOf, today) === "soon")))
          .map((row) => ({ pmu, row, section: section.component, weekOf: latest.weekOf, serial: numbers.get(row.id) }))
      );
    });
  }, [entries, today]);

  if (!entries) {
    return (
      <div className="grid gap-4 md:grid-cols-3" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-64 animate-pulse rounded-2xl bg-raised" />
        ))}
      </div>
    );
  }

  const totals = entries.reduce(
    (sum, { latest }) => {
      if (!latest) return sum;
      const s = weekStats(latest, today);
      return { total: sum.total + s.total, done: sum.done + s.done };
    },
    { total: 0, done: 0 }
  );

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="text-sm text-muted">
          Latest week of each PMU · {totals.total} rows, {totals.done} done · view only: open a PMU to read it and comment on any row or cell
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-3">
        {entries.map(({ pmu, latest, weekCount, openComments }) => {
          const info = PMUS[pmu];
          const stats = latest ? weekStats(latest, today) : null;
          const pct = stats && stats.total ? Math.round((stats.done / stats.total) * 100) : 0;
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
                    <Stat icon={<ListChecks className="h-3.5 w-3.5" aria-hidden />} label="Rows" value={stats.total} />
                    <Stat icon={<CircleCheckBig className="h-3.5 w-3.5" aria-hidden />} label="Done" value={stats.done} tone="text-good" />
                    {info.layout === "tracker" && (
                      <>
                        <Stat icon={<Siren className="h-3.5 w-3.5" aria-hidden />} label="Critical open" value={stats.open.Critical} tone="text-danger" />
                        <Stat icon={<AlertTriangle className="h-3.5 w-3.5" aria-hidden />} label="Overdue" value={stats.overdue} tone="text-warn" />
                      </>
                    )}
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

      <section className="mt-8">
        <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
          <AlertTriangle className="h-5 w-5 text-warn" aria-hidden /> Needs attention
        </h2>
        {attention.length === 0 ? (
          <Empty title="Nothing overdue">
            <p>Overdue tasks, and critical ones due within three days, appear here.</p>
          </Empty>
        ) : (
          <ul className={`${card} divide-y divide-line overflow-hidden`}>
            {attention.map(({ pmu, row, section, weekOf, serial }) => {
              const due = dueDateOf(row, weekOf)!;
              const overdue = dueTone(row, weekOf, today) === "overdue";
              return (
                <li key={`${pmu}-${row.id}`}>
                  <button
                    type="button"
                    className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-raised"
                    onClick={() => navigate(`/${pmu}?week=${weekOf}`)}
                  >
                    <PmuBadge pmu={pmu} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-sm font-medium">
                        <span className="text-muted">#{serial} </span>
                        <RichText text={row.task} />
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted">
                        {section}
                        {row.responsibility ? ` · ${row.responsibility}` : ""}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <PriorityChip priority={row.priority} />
                      <span className={`text-xs font-semibold ${overdue ? "text-danger" : "text-warn"}`}>
                        {overdue ? "Overdue · " : "Due "}
                        {formatSheetDate(due)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
