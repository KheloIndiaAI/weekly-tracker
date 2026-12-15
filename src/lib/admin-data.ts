import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { todayISO } from "./dates";
import type { Priority } from "./priorities";
import { setPriority, usePriorityRows } from "./priority-data";
import type { Week } from "./sheet";
import type { PmuId } from "./users";
import { trackedItems, type Entry, type Followup, type TrackedItem } from "./tracking";

/**
 * Everything the super admin's pages show: the latest sheet of each PMU and the admin's follow-up settings.
 * It is read again every 30 seconds and whenever the tab is opened again, so a PMU saving a change shows up
 * here without anyone reloading.
 */
export function useAdminData() {
  const [data, setData] = useState<{ entries: Entry[]; followups: Followup[]; priorities: Priority[] } | null>(null);
  const [failed, setFailed] = useState<Error | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const next = await api<{ entries: Entry[]; followups: Followup[]; priorities: Priority[] }>("/api/overview");
      setData({ entries: next.entries, followups: next.followups ?? [], priorities: next.priorities ?? [] });
      setFailed(null);
      setLoadedAt(Date.now());
    } catch (err) {
      setFailed(err instanceof Error ? err : new Error("Couldn't load the sheets."));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const tick = () => document.visibilityState === "visible" && void refresh();
    const timer = window.setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  /** Shows a saved follow-up at once, without waiting for the next refresh. */
  const saveFollowup = useCallback((followup: Followup) => {
    setData((now) =>
      now ? { ...now, followups: [...now.followups.filter((f) => !(f.pmu === followup.pmu && f.rowId === followup.rowId)), followup] } : now
    );
  }, []);

  const today = todayISO();
  const items = useMemo<TrackedItem[]>(() => (data ? trackedItems(data.entries, data.followups) : []), [data]);
  /** Keys of the items starred for today. A finished item is never one. */
  const starred = useMemo(() => {
    const marks = new Set((data?.priorities ?? []).map((p) => `${p.pmu}:${p.rowId}`));
    return new Set(items.filter((i) => !i.done && marks.has(i.key)).map((i) => i.key));
  }, [data, items]);
  /** Keys of the stars a team put on itself, rather than the super admin. */
  const teamStarred = useMemo(() => new Set((data?.priorities ?? []).filter((p) => !p.byAdmin).map((p) => `${p.pmu}:${p.rowId}`)), [data]);

  /** Stars or unstars an item at once, then saves it. */
  const toggleStar = useCallback(
    async ({ pmu, rowId, key }: TrackedItem) => {
      const on = !starred.has(key);
      setData((now) => {
        if (!now) return now;
        const rest = now.priorities.filter((p) => !(p.pmu === pmu && p.rowId === rowId));
        return { ...now, priorities: on ? [...rest, { pmu, rowId, byAdmin: true }] : rest };
      });
      try {
        await setPriority(pmu, rowId, on);
      } finally {
        await refresh();
      }
    },
    [starred, refresh]
  );

  return { entries: data?.entries ?? null, followups: data?.followups ?? [], items, starred, teamStarred, toggleStar, today, loadedAt, failed, refresh, saveFollowup };
}

export type AdminData = ReturnType<typeof useAdminData>;

/**
 * A PMU's own sheet, worked out the way the admin's pages work it out, so the PMU can see how its items look to the admin.
 * Nothing the admin has written (follow-up notes, history) is part of this; it comes only from the PMU's own sheet.
 */
export function usePmuTracking(pmu: PmuId, active: boolean) {
  const [entry, setEntry] = useState<Entry | null>(null);
  const [follows, setFollows] = useState<Followup[]>([]);
  const [failed, setFailed] = useState<Error | null>(null);

  const refresh = useCallback(async () => {
    try {
      const { weeks } = await api<{ weeks: string[] }>(`/api/pmus/${pmu}/weeks`);
      const [latest, { dates }] = await Promise.all([
        weeks[0] ? api<{ week: Week }>(`/api/pmus/${pmu}/weeks/${weeks[0]}`).then((r) => r.week) : Promise.resolve(null),
        // How the admin follows this PMU's items up: dates, how often, and the notes (not who wrote them).
        api<{ dates: Pick<Followup, "rowId" | "cadence" | "nextOn" | "lastAt" | "note" | "history">[] }>(`/api/pmus/${pmu}/followups`),
      ]);
      setFollows(dates.map((d) => ({ ...d, pmu, lastBy: null })));
      setEntry({ pmu, weekCount: weeks.length, latest });
      setFailed(null);
    } catch (err) {
      setFailed(err instanceof Error ? err : new Error("Couldn't load your sheet."));
    }
  }, [pmu]);

  useEffect(() => {
    if (!active) return;
    void refresh();
    const tick = () => document.visibilityState === "visible" && void refresh();
    const timer = window.setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [active, refresh]);

  const today = todayISO();
  const items = useMemo<TrackedItem[]>(() => (entry ? trackedItems([entry], follows) : []), [entry, follows]);
  const { rowIds } = usePriorityRows(pmu, active);
  const priorities = useMemo(() => new Set(rowIds), [rowIds]);
  const starred = useMemo(() => {
    const marks = new Set(rowIds);
    return new Set(items.filter((i) => !i.done && marks.has(i.rowId)).map((i) => i.key));
  }, [rowIds, items]);
  return { items, starred, today, loaded: entry !== null, failed, week: entry?.latest ?? null, priorities };
}
