import { useEffect, useState } from "react";
import { BellRing, LayoutDashboard, Rows3 } from "lucide-react";
import { useToast } from "@/components/toast";
import { useAdminData, type AdminData } from "@/lib/admin-data";
import { navigate } from "@/lib/router";
import { DashboardPage } from "./admin-dashboard";
import { FollowupsPage } from "./admin-followups";
import { SectionsPage } from "./admin-sections";

const TABS = [
  { href: "/overview", label: "Dashboard", icon: LayoutDashboard },
  { href: "/overview/followups", label: "Follow-ups", icon: BellRing },
  { href: "/overview/sections", label: "Sections", icon: Rows3 },
] as const;

export type AdminPageProps = { data: AdminData };

/** The super admin's pages: the dashboard, the daily and weekly follow-up lists, and every section as its own sheet. */
export function AdminArea({ path }: { path: string }) {
  const data = useAdminData();
  const { fail } = useToast();
  const [reported, setReported] = useState(false);
  useEffect(() => {
    // Say so once if the first load fails; later refreshes fail quietly and try again.
    if (data.failed && !data.entries && !reported) {
      setReported(true);
      fail(data.failed);
    }
  }, [data.failed, data.entries, reported, fail]);

  const sub = path.split("/")[2] ?? "";
  const page = sub === "followups" ? "/overview/followups" : sub === "sections" ? "/overview/sections" : "/overview";
  const due = data.lists.daily.length;

  return (
    <div>
      <nav aria-label="Admin pages" className="no-print -mx-3 mb-4 overflow-x-auto px-3 sm:mx-0 sm:px-0">
        <div className="inline-flex min-w-full gap-1 rounded-xl border border-line bg-raised p-1 sm:min-w-0">
          {TABS.map((tab) => (
            <a
              key={tab.href}
              href={tab.href}
              aria-current={page === tab.href ? "page" : undefined}
              onClick={(event) => {
                event.preventDefault();
                navigate(tab.href);
              }}
              className="flex min-h-10 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-sm font-medium text-muted transition-colors hover:text-ink aria-[current=page]:bg-surface aria-[current=page]:text-ink aria-[current=page]:shadow-sm sm:flex-none"
            >
              <tab.icon className="h-4 w-4" aria-hidden />
              {tab.label}
              {tab.href === "/overview/followups" && due > 0 && (
                <span className="rounded-full bg-danger px-1.5 text-[11px] font-bold leading-5 text-on-accent" aria-label={`${due} to chase today`}>
                  {due}
                </span>
              )}
            </a>
          ))}
        </div>
      </nav>

      {!data.entries ? (
        <div className="grid gap-4 md:grid-cols-3" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-64 animate-pulse rounded-2xl bg-raised" />
          ))}
        </div>
      ) : page === "/overview/followups" ? (
        <FollowupsPage data={data} />
      ) : page === "/overview/sections" ? (
        <SectionsPage data={data} />
      ) : (
        <DashboardPage data={data} />
      )}
    </div>
  );
}
