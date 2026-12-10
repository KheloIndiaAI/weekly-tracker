import { useState } from "react";
import { BellRing, CalendarClock, CircleCheckBig, PauseCircle, TimerOff } from "lucide-react";
import { FollowupSheet } from "@/components/followup-sheet";
import { ItemCard } from "@/components/item-card";
import { useToast } from "@/components/toast";
import { Empty, PmuBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { formatDay } from "@/lib/dates";
import { setQuery } from "@/lib/router";
import { cadenceOf, nextAfterDone, type Followup, type TrackedItem } from "@/lib/tracking";
import { PMU_IDS, PMUS, type PmuId } from "@/lib/users";
import type { AdminPageProps } from "./admin";

type Tab = "daily" | "weekly" | "none" | "up" | "paused";

const TAB_INFO: Record<Tab, { label: string; icon: typeof BellRing; title: (date: string) => string; empty: string; hint: string }> = {
  daily: {
    label: "Daily",
    icon: BellRing,
    title: (d) => `Daily list for ${formatDay(d)}`,
    empty: "Nothing to chase today. Everything on the daily list has been followed up.",
    hint: "Critical items, anything overdue, and anything due within 3 days, plus items you set to daily. Press Followed up and an item leaves the list until tomorrow.",
  },
  weekly: {
    label: "Weekly",
    icon: CalendarClock,
    title: () => "Weekly follow-up list",
    empty: "No weekly follow-ups are due. Everything has been followed up this week.",
    hint: "Open items that aren't pressing, plus items you set to weekly. Press Followed up and an item returns in 7 days.",
  },
  none: {
    label: "No timeline",
    icon: TimerOff,
    title: () => "Items with no timeline",
    empty: "Every open item has a due date or a follow-up date.",
    hint: "Open items with no due date on the PMU's sheet and no follow-up date from you. Open one and set a follow-up date to put it on a timeline.",
  },
  up: {
    label: "Up to date",
    icon: CircleCheckBig,
    title: () => "Followed up, nothing due yet",
    empty: "Nothing here yet. Items you have followed up appear here until their next follow-up.",
    hint: "Items followed up already. They return to a list on their next follow-up date.",
  },
  paused: {
    label: "Paused",
    icon: PauseCircle,
    title: () => "Paused items",
    empty: "No items are paused.",
    hint: "Items you set to Pause. They stay off both lists until you turn them back on.",
  },
};

const TABS = Object.keys(TAB_INFO) as Tab[];

export function FollowupsPage({ data }: AdminPageProps) {
  const { lists, items, today } = data;
  const { show, fail } = useToast();
  const [tab, setTab] = useState<Tab>(() => {
    const asked = new URLSearchParams(window.location.search).get("tab");
    return TABS.includes(asked as Tab) ? (asked as Tab) : "daily";
  });
  const [pmu, setPmu] = useState<PmuId | "all">("all");
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const openItem: TrackedItem | undefined = items.find((i) => i.key === open);

  const listFor: Record<Tab, TrackedItem[]> = {
    daily: lists.daily,
    weekly: lists.weekly,
    none: lists.noTimeline,
    up: lists.upToDate,
    paused: lists.paused,
  };
  const shown = listFor[tab].filter((i) => pmu === "all" || i.pmu === pmu);
  const info = TAB_INFO[tab];

  async function followedUp(item: TrackedItem) {
    setBusy(item.key);
    try {
      const next = nextAfterDone(cadenceOf(item), today);
      const { followup } = await api<{ followup: Followup }>(`/api/admin/followups/${item.pmu}/${item.rowId}/done`, "POST", { note: "", nextOn: next });
      data.saveFollowup(followup);
      show(next ? `Followed up. Back on the list ${formatDay(next, true)}.` : "Marked followed up.");
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Follow-ups</h1>
        <p className="text-sm text-muted">
          What to chase today and this week, across all three PMUs. Updates itself as the PMUs save.
        </p>
      </header>

      <div role="tablist" aria-label="Follow-up lists" className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:px-0">
        {TABS.map((id) => {
          const Icon = TAB_INFO[id].icon;
          const count = listFor[id].filter((i) => pmu === "all" || i.pmu === pmu).length;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => {
                setTab(id);
                setQuery("tab", id);
              }}
              className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-line bg-surface px-3.5 text-sm font-medium text-muted transition-colors aria-selected:border-accent aria-selected:bg-accent-soft aria-selected:text-accent-ink"
            >
              <Icon className="h-4 w-4" aria-hidden />
              {TAB_INFO[id].label}
              <span className={`rounded-full px-1.5 text-xs font-bold leading-5 tabular-nums ${id === "daily" && count > 0 ? "bg-danger text-on-accent" : "bg-raised text-ink"}`}>{count}</span>
            </button>
          );
        })}
      </div>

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

      <div>
        <h2 className="text-lg font-semibold">
          {info.title(today)} · {shown.length}
        </h2>
        <p className="text-sm text-muted">{info.hint}</p>
      </div>

      {shown.length === 0 ? (
        <Empty title={info.empty} />
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {shown.map((item) => (
            <div key={item.key} className={busy === item.key ? "pointer-events-none opacity-60" : ""}>
              <ItemCard item={item} today={today} onOpen={() => setOpen(item.key)} onFollowedUp={tab === "daily" || tab === "weekly" ? () => void followedUp(item) : undefined} />
            </div>
          ))}
        </div>
      )}

      {openItem && <FollowupSheet item={openItem} today={today} onSaved={data.saveFollowup} onClose={() => setOpen(null)} />}
    </div>
  );
}
