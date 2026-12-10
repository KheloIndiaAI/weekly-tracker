import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import type { PmuId } from "./users";

export const setPriority = (pmu: PmuId, rowId: string, on: boolean) => api(`/api/admin/priorities/${pmu}/${rowId}`, on ? "PUT" : "DELETE");

/** The rows starred for one PMU, read again every 30 seconds and whenever the tab is opened again. */
export function usePriorityRows(pmu: PmuId, active = true) {
  const [rowIds, setRowIds] = useState<string[]>([]);

  const refresh = useCallback(async () => {
    try {
      const next = await api<{ rowIds: string[] }>(`/api/pmus/${pmu}/priorities`);
      setRowIds(next.rowIds);
    } catch {
      // Offline or signed out: the next refresh tries again.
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

  return { rowIds, setRowIds, refresh };
}
