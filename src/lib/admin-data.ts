import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { todayISO } from "./dates";
import { followupLists, trackedItems, type Entry, type Followup, type TrackedItem } from "./tracking";

/**
 * Everything the super admin's pages show: the latest sheet of each PMU and the admin's follow-up settings.
 * It is read again every 30 seconds and whenever the tab is opened again, so a PMU saving a change shows up
 * here without anyone reloading.
 */
export function useAdminData() {
  const [data, setData] = useState<{ entries: Entry[]; followups: Followup[] } | null>(null);
  const [failed, setFailed] = useState<Error | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const next = await api<{ entries: Entry[]; followups: Followup[] }>("/api/overview");
      setData({ entries: next.entries, followups: next.followups ?? [] });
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
  const items = useMemo<TrackedItem[]>(() => (data ? trackedItems(data.entries, data.followups, today) : []), [data, today]);
  const lists = useMemo(() => followupLists(items, today), [items, today]);

  return { entries: data?.entries ?? null, followups: data?.followups ?? [], items, lists, today, loadedAt, failed, refresh, saveFollowup };
}

export type AdminData = ReturnType<typeof useAdminData>;
