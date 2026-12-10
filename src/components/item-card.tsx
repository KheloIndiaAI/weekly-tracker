import { CalendarClock, Check, ChevronRight, ExternalLink } from "lucide-react";
import { formatDay, relativeTime } from "@/lib/dates";
import { navigate } from "@/lib/router";
import { cadenceOf, daysSinceUpdate, nextFollowup, type TrackedItem } from "@/lib/tracking";
import { PMUS } from "@/lib/users";
import { btn, PmuBadge, PriorityChip } from "./ui";

/** Days a PMU can leave an open item untouched before it is flagged. */
export const STALE_DAYS = 7;

export function timelineLabel(item: TrackedItem): string {
  if (item.done) return "Done";
  if (item.daysLeft === null) return "No timeline";
  if (item.daysLeft < 0) return `Overdue by ${-item.daysLeft} d`;
  if (item.daysLeft === 0) return "Due today";
  if (item.daysLeft <= 3) return `Due in ${item.daysLeft} d`;
  return `Due ${formatDay(item.due!, true)}`;
}

const TONE = {
  overdue: "bg-danger-soft text-danger",
  soon: "bg-warn-soft text-warn",
  later: "bg-raised text-ink",
  none: "border border-dashed border-line-strong text-muted",
  done: "bg-good-soft text-good",
} as const;

export function TimelineChip({ item }: { item: TrackedItem }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ${TONE[item.tone]}`}>{timelineLabel(item)}</span>;
}

/** "Updated 2 d ago", or a warning once an open item has gone quiet. */
export function UpdatedLabel({ item, today }: { item: TrackedItem; today: string }) {
  const quiet = daysSinceUpdate(item, today);
  if (!item.updatedAt || quiet === null) return <span className="text-muted">Update time not recorded yet</span>;
  const stale = !item.done && quiet >= STALE_DAYS;
  return (
    <span className={stale ? "font-semibold text-warn" : "text-muted"}>
      {stale ? `No update for ${quiet} days` : `PMU updated ${relativeTime(item.updatedAt)}`}
    </span>
  );
}

/** The follow-up line. `forPmu` words it for the PMU: when the admin last followed up and when they will next. */
export function FollowupLabel({ item, today, forPmu = false }: { item: TrackedItem; today: string; forPmu?: boolean }) {
  const cadence = cadenceOf(item);
  if (cadence === "off") return <span className="text-muted">{item.done ? "Done" : forPmu ? "Admin follow-up paused" : "Follow-up paused"}</span>;
  const next = nextFollowup(item, today);
  const last = item.follow?.lastAt;
  if (forPmu) {
    return (
      <span className="text-muted">
        Admin follow-up ({cadence})
        {next ? (next < today ? " · was due " + formatDay(next, true) : next === today ? " · due today" : ` · next ${formatDay(next, true)}`) : ""}
        {last ? ` · last ${formatDay(last.slice(0, 10), true)}` : " · not followed up yet"}
      </span>
    );
  }
  return (
    <span className="text-muted">
      {cadence === "daily" ? "Daily" : "Weekly"} follow-up
      {next ? (next <= today ? " · due now" : ` · next ${formatDay(next, true)}`) : ""}
      {last ? ` · last ${relativeTime(last)}` : " · not followed up yet"}
    </span>
  );
}

/**
 * The admin's note on an item. The PMU also gets the earlier follow-ups that carried a note, so it can see
 * what was asked and when. Admins see the full history in the follow-up panel instead.
 */
export function FollowupNote({ item, forPmu = false, compact = false }: { item: TrackedItem; forPmu?: boolean; compact?: boolean }) {
  const note = item.follow?.note?.trim();
  const earlier = forPmu ? (item.follow?.history ?? []).filter((h) => h.note.trim() !== note) : [];
  if (!note && earlier.length === 0) return null;
  return (
    <div className={compact ? "mt-1.5 text-xs" : "mt-1 text-xs"}>
      {note && (
        <p className="whitespace-pre-line rounded-lg bg-accent-soft px-2.5 py-1.5 text-accent-ink">
          <span className="font-semibold">{forPmu ? "Admin's note: " : "Note: "}</span>
          {note}
        </p>
      )}
      {earlier.length > 0 && (
        <details className="mt-1 text-muted">
          <summary className="cursor-pointer select-none py-1 font-medium">Earlier follow-ups ({earlier.length})</summary>
          <ul className="space-y-1 pb-1">
            {earlier.map((h) => (
              <li key={h.at} className="rounded-lg border border-line px-2.5 py-1.5">
                <span className="font-semibold text-ink">{formatDay(h.at.slice(0, 10), true)}</span> · {h.note}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** The path that opens the item in its PMU's own sheet. */
export const openInSheet = (item: TrackedItem) => `/${item.pmu}?week=${item.weekOf}&row=${item.rowId}`;

export function ItemCard({
  item,
  today,
  onOpen,
  onFollowedUp,
  showSection = true,
  forPmu = false,
}: {
  item: TrackedItem;
  today: string;
  onOpen: () => void;
  /** When given, the card has a one-tap "Followed up" button. */
  onFollowedUp?: () => void;
  showSection?: boolean;
  /** Shown to a PMU: what the admin sees of the item, without the admin's own follow-up notes and buttons. */
  forPmu?: boolean;
}) {
  return (
    <article className="rounded-2xl border border-line bg-surface p-3.5 shadow-sm sm:p-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <PmuBadge pmu={item.pmu} size="sm" />
        <span className="min-w-0 flex-1 truncate text-xs text-muted">
          {PMUS[item.pmu].name}
          {showSection ? ` · ${item.section}` : ""} · #{item.serial}
        </span>
        <PriorityChip priority={item.priority} />
        <TimelineChip item={item} />
      </div>

      <button type="button" onClick={onOpen} className="mt-2 block w-full text-left">
        <p className="font-semibold leading-snug">{item.title || "(untitled)"}</p>
        {item.detail && <p className="mt-0.5 line-clamp-2 text-sm text-muted">{item.detail}</p>}
        {(item.owner || item.responsibility) && (
          <p className="mt-0.5 text-xs text-muted">{[item.owner, item.responsibility].filter(Boolean).join(" · ")}</p>
        )}
      </button>

      {(item.status || item.nextSteps) && (
        <dl className={`mt-2.5 grid grid-cols-1 gap-2 text-sm ${item.status && item.nextSteps ? "sm:grid-cols-2" : ""}`}>
          {item.status && (
            <div className="rounded-lg bg-raised/70 px-2.5 py-1.5">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Status</dt>
              <dd className="line-clamp-3 whitespace-pre-line">{item.status.replace(/\*\*/g, "")}</dd>
            </div>
          )}
          {item.nextSteps && (
            <div className="rounded-lg bg-raised/70 px-2.5 py-1.5">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Next steps</dt>
              <dd className="line-clamp-3 whitespace-pre-line">{item.nextSteps.replace(/\*\*/g, "")}</dd>
            </div>
          )}
        </dl>
      )}

      <p className="mt-2.5 text-xs leading-5">
        <UpdatedLabel item={item} today={today} />
        <br />
        <FollowupLabel item={item} today={today} forPmu={forPmu} />
      </p>
      <FollowupNote item={item} forPmu={forPmu} />

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {onFollowedUp && (
          <button type="button" className={`${btn.primary} min-h-10 px-3 text-sm`} onClick={onFollowedUp}>
            <Check className="h-4 w-4" aria-hidden /> Followed up
          </button>
        )}
        {!forPmu && (
          <button type="button" className={`${btn.secondary} min-h-10 px-3 text-sm`} onClick={onOpen}>
            <CalendarClock className="h-4 w-4" aria-hidden /> Follow-up
          </button>
        )}
        <a
          href={openInSheet(item)}
          onClick={(event) => {
            event.preventDefault();
            navigate(openInSheet(item));
          }}
          className={`${btn.ghost} ml-auto min-h-10 px-2.5 text-sm`}
        >
          <ExternalLink className="h-4 w-4" aria-hidden /> <span className="max-sm:sr-only">Open in sheet</span>
          <ChevronRight className="h-4 w-4 sm:hidden" aria-hidden />
        </a>
      </div>
    </article>
  );
}
