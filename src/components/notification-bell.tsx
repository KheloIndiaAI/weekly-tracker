import { useCallback, useEffect, useState } from "react";
import { Bell, BellRing, MessageSquare, Star, X } from "lucide-react";
import { api } from "@/lib/api";
import { relativeTime } from "@/lib/dates";
import { noticeLabel, type Notice } from "@/lib/notifications";
import { navigate } from "@/lib/router";
import type { PmuId } from "@/lib/users";
import { Pagination, usePaging } from "./pagination";
import { btn, Menu } from "./ui";

const ICON = { priority: Star, comment: MessageSquare, followup: BellRing };

/** Where a notification leads: the admin's notes are on "How admin sees it", the rest on the sheet. */
function target(notice: Notice): string {
  const { pmu } = notice;
  if (notice.kind === "followup") return `/${pmu}/admin-view?s=${encodeURIComponent(`${pmu}:${notice.sectionId}`)}`;
  const sheet = `/${pmu}?week=${notice.weekOf}&row=${notice.rowId}`;
  return notice.kind === "comment" ? `${sheet}&comments=${notice.cell ?? "row"}` : sheet;
}

/** Notifications not yet dismissed, read again every 30 seconds and whenever the tab is opened again. */
function useNotices(pmu: PmuId | null) {
  const [notices, setNotices] = useState<Notice[]>([]);
  const base = pmu ? `/api/pmus/${pmu}/notifications` : "/api/admin/notifications";

  const refresh = useCallback(async () => {
    try {
      const next = await api<{ notices: Notice[] }>(base);
      setNotices(next.notices);
    } catch {
      // Offline or signed out: the next refresh tries again.
    }
  }, [base]);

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

  // The screen changes straight away; if saving fails, the next refresh puts things back.
  const send = useCallback(
    (action: "seen" | "dismiss", body: { ids: string[] } | { upTo: string }) => {
      api(`${base}/${action}`, "POST", body).catch(() => void refresh());
    },
    [base, refresh]
  );

  const markSeen = useCallback(
    (ids: string[]) => {
      setNotices((list) => list.map((n) => (ids.includes(n.id) ? { ...n, seen: true } : n)));
      send("seen", { ids });
    },
    [send]
  );

  const dismiss = (id: string) => {
    setNotices((list) => list.filter((n) => n.id !== id));
    send("dismiss", { ids: [id] });
  };

  const clearAll = () => {
    if (notices.length === 0) return;
    setNotices([]);
    send("dismiss", { upTo: notices.reduce((newest, n) => (n.createdAt > newest ? n.createdAt : newest), "") });
  };

  return { notices, markSeen, dismiss, clearAll };
}

function NoticeList({
  forAdmin,
  notices,
  onSeen,
  onDismiss,
  onClearAll,
  close,
}: {
  forAdmin: boolean;
  notices: Notice[];
  onSeen: (ids: string[]) => void;
  onDismiss: (id: string) => void;
  onClearAll: () => void;
  close: () => void;
}) {
  // Opening the list clears the alert. The ones that were new keep a dot while it stays open.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const paging = usePaging(notices.length, { size: 5 });
  useEffect(() => {
    const ids = notices.filter((n) => !n.seen).map((n) => n.id);
    if (ids.length === 0) return;
    setFresh((set) => new Set([...set, ...ids]));
    onSeen(ids);
  }, [notices, onSeen]);

  return (
    <div className="w-[min(21rem,calc(100vw-7rem))]">
      <div className="flex min-h-9 items-center justify-between gap-2 px-3 pb-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Notifications</p>
        {notices.length > 0 && (
          <button type="button" className="rounded-md px-2 py-1 text-xs font-semibold text-accent-ink hover:bg-raised" onClick={onClearAll}>
            Clear all
          </button>
        )}
      </div>
      {notices.length === 0 ? (
        <p className="px-3 pb-2 text-sm text-muted">You're all caught up.</p>
      ) : (
        <ul className="max-h-[60dvh] overflow-y-auto">
          {notices.slice(paging.start, paging.start + paging.size).map((notice) => {
            const Icon = ICON[notice.kind];
            return (
              <li key={notice.id} className="flex items-start rounded-lg transition-colors hover:bg-raised">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    close();
                    navigate(target(notice));
                  }}
                  className="flex min-w-0 flex-1 items-start gap-2.5 rounded-lg py-2 pl-3 pr-1 text-left"
                >
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-warn" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-muted">
                      {noticeLabel(notice, forAdmin)}
                      {fresh.has(notice.id) && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" role="img" aria-label="New" />}
                    </span>
                    <span className="line-clamp-2 text-sm font-medium text-ink">{notice.title || "(untitled)"}</span>
                    {notice.body && <span className="mt-0.5 line-clamp-2 text-sm text-muted">“{notice.body}”</span>}
                    <span className="mt-0.5 block truncate text-xs text-muted">
                      {notice.group} · {relativeTime(notice.createdAt)}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="mr-1 mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface hover:text-ink"
                  aria-label={`Dismiss: ${notice.title || "(untitled)"}`}
                  title="Dismiss"
                  onClick={() => onDismiss(notice.id)}
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <Pagination paging={paging} noun="notification" compact className="px-2 pt-2" />
    </div>
  );
}

/** Alerts in the top bar: how many are new, and what they are. `pmu` is null for the super admin. */
export function NotificationBell({ pmu }: { pmu: PmuId | null }) {
  const { notices, markSeen, dismiss, clearAll } = useNotices(pmu);
  const count = notices.filter((n) => !n.seen).length;

  return (
    <Menu
      className={`${btn.icon} relative`}
      icon={<Bell className="h-4.5 w-4.5" aria-hidden />}
      label={
        <>
          <span className="sr-only" aria-live="polite">
            {count ? `${count} new ${count === 1 ? "notification" : "notifications"}` : "Notifications"}
          </span>
          {count > 0 && (
            <span aria-hidden className="absolute right-0.5 top-0.5 min-w-4 rounded-full bg-danger px-1 text-[10px] font-bold leading-4 text-on-accent">
              {count}
            </span>
          )}
        </>
      }
    >
      {(close) => <NoticeList forAdmin={pmu === null} notices={notices} onSeen={markSeen} onDismiss={dismiss} onClearAll={clearAll} close={close} />}
    </Menu>
  );
}
