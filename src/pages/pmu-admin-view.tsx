import { useEffect, useState } from "react";
import { ClipboardList, Eye } from "lucide-react";
import { useToast } from "@/components/toast";
import { usePmuTracking } from "@/lib/admin-data";
import { navigate } from "@/lib/router";
import type { PmuId } from "@/lib/users";
import { SectionsPage } from "./admin-sections";

/** The two pages a PMU has: its sheet, and how that sheet looks on the admin's dashboard. */
export function PmuTabs({ pmu, view }: { pmu: PmuId; view: "sheet" | "admin" }) {
  const tabs = [
    { id: "sheet", href: `/${pmu}`, label: "My sheet", icon: ClipboardList },
    { id: "admin", href: `/${pmu}/admin-view`, label: "How admin sees it", icon: Eye },
  ] as const;
  return (
    <nav aria-label="Pages" className="no-print mb-4">
      <div className="inline-flex gap-1 rounded-xl border border-line bg-raised p-1">
        {tabs.map((tab) => (
          <a
            key={tab.id}
            href={tab.href}
            aria-current={view === tab.id ? "page" : undefined}
            onClick={(event) => {
              event.preventDefault();
              navigate(tab.href);
            }}
            className="flex min-h-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-sm font-medium text-muted transition-colors hover:text-ink aria-[current=page]:bg-surface aria-[current=page]:text-ink aria-[current=page]:shadow-sm"
          >
            <tab.icon className="h-4 w-4" aria-hidden />
            {tab.label}
          </a>
        ))}
      </div>
    </nav>
  );
}

/** A PMU's own sections laid out as the admin sees them, worked out from the PMU's own sheet. */
export function PmuAdminView({ pmu }: { pmu: PmuId }) {
  const { fail } = useToast();
  const data = usePmuTracking(pmu, true);
  const [reported, setReported] = useState(false);
  useEffect(() => {
    if (data.failed && !data.loaded && !reported) {
      setReported(true);
      fail(data.failed);
    }
  }, [data.failed, data.loaded, reported, fail]);

  if (!data.loaded) return <div className="h-64 animate-pulse rounded-2xl bg-raised" aria-busy="true" />;
  return <SectionsPage data={data} mode="pmu" />;
}
