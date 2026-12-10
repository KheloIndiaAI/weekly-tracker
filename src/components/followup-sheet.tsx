import { useEffect, useState } from "react";
import { Check, ExternalLink, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { formatDay, relativeTime } from "@/lib/dates";
import { navigate } from "@/lib/router";
import { cadenceOf, nextAfterDone, nextFollowup, type Cadence, type Followup, type FollowupLogEntry, type TrackedItem } from "@/lib/tracking";
import { PMUS } from "@/lib/users";
import { FollowupLabel, openInSheet, TimelineChip, UpdatedLabel } from "./item-card";
import { useToast } from "./toast";
import { btn, field, label, PmuBadge, PriorityChip, Segmented, Sheet } from "./ui";

type Choice = "auto" | Cadence;

/** The super admin's follow-up for one item: how often, when next, what was said, and what has been done so far. */
export function FollowupSheet({
  item,
  today,
  onSaved,
  onClose,
}: {
  item: TrackedItem;
  today: string;
  onSaved: (followup: Followup) => void;
  onClose: () => void;
}) {
  const { show, fail } = useToast();
  const [choice, setChoice] = useState<Choice>(item.follow?.cadence ?? "auto");
  const [nextOn, setNextOn] = useState(item.follow?.nextOn ?? "");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState<"" | "save" | "done">("");
  const [log, setLog] = useState<FollowupLogEntry[] | null>(null);
  const path = `/api/admin/followups/${item.pmu}/${item.rowId}`;

  useEffect(() => {
    let live = true;
    api<{ log: FollowupLogEntry[] }>(`${path}/log`)
      .then((r) => live && setLog(r.log))
      .catch(() => live && setLog([]));
    return () => {
      live = false;
    };
  }, [path]);

  const auto = cadenceOf({ ...item, follow: item.follow ? { ...item.follow, cadence: null } : null });
  const effective: Cadence = choice === "auto" ? auto : choice;
  const preview = nextFollowup({ ...item, follow: { ...(item.follow ?? { pmu: item.pmu, rowId: item.rowId, note: "", lastAt: null, lastBy: null }), cadence: choice === "auto" ? null : choice, nextOn: nextOn || null } }, today);

  async function save() {
    setSaving("save");
    try {
      const { followup } = await api<{ followup: Followup }>(path, "PUT", { cadence: choice === "auto" ? null : choice, nextOn: nextOn || null, note: note.trim() || undefined });
      onSaved(followup);
      show("Follow-up settings saved");
      onClose();
    } catch (err) {
      fail(err);
    } finally {
      setSaving("");
    }
  }

  async function followedUp() {
    setSaving("done");
    try {
      // A date typed in the box wins; otherwise the next follow-up is one cadence from today.
      const next = nextOn && nextOn > today ? nextOn : nextAfterDone(effective, today);
      const { followup } = await api<{ followup: Followup }>(`${path}/done`, "POST", { note: note.trim(), nextOn: next });
      if (choice !== (item.follow?.cadence ?? "auto")) {
        const saved = await api<{ followup: Followup }>(path, "PUT", { cadence: choice === "auto" ? null : choice });
        onSaved(saved.followup);
      } else onSaved(followup);
      show(next ? `Marked followed up. Next: ${formatDay(next, true)}` : "Marked followed up");
      onClose();
    } catch (err) {
      fail(err);
    } finally {
      setSaving("");
    }
  }

  return (
    <Sheet
      title="Follow-up"
      subtitle={
        <span className="inline-flex items-center gap-2">
          <PmuBadge pmu={item.pmu} size="sm" /> {PMUS[item.pmu].name} · {item.section}
        </span>
      }
      onClose={onClose}
      footer={
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`${btn.primary} min-h-11 flex-1`} disabled={Boolean(saving)} onClick={() => void followedUp()}>
            {saving === "done" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />} Followed up
          </button>
          <button type="button" className={`${btn.secondary} min-h-11`} disabled={Boolean(saving)} onClick={() => void save()}>
            {saving === "save" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Save settings
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <PriorityChip priority={item.priority} />
            <TimelineChip item={item} />
          </div>
          <p className="mt-2 font-semibold leading-snug">{item.title}</p>
          {item.detail && <p className="mt-0.5 text-sm text-muted">{item.detail}</p>}
          {(item.owner || item.responsibility) && <p className="mt-0.5 text-xs text-muted">{[item.owner, item.responsibility].filter(Boolean).join(" · ")}</p>}
          {item.due && <p className="mt-1 text-xs text-muted">Due {formatDay(item.due)}</p>}
        </div>

        {(item.status || item.nextSteps) && (
          <dl className="grid gap-2 text-sm">
            {item.status && (
              <div className="rounded-lg bg-raised/70 px-3 py-2">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Status</dt>
                <dd className="whitespace-pre-line">{item.status.replace(/\*\*/g, "")}</dd>
              </div>
            )}
            {item.nextSteps && (
              <div className="rounded-lg bg-raised/70 px-3 py-2">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Next steps</dt>
                <dd className="whitespace-pre-line">{item.nextSteps.replace(/\*\*/g, "")}</dd>
              </div>
            )}
          </dl>
        )}

        <p className="text-xs leading-5">
          <UpdatedLabel item={item} today={today} />
          <br />
          <FollowupLabel item={item} today={today} />
        </p>

        <div>
          <span className={label}>How often to follow up</span>
          <Segmented<Choice>
            label="Follow-up cadence"
            value={choice}
            onChange={setChoice}
            options={[
              { value: "auto", label: "Auto" },
              { value: "daily", label: "Daily" },
              { value: "weekly", label: "Weekly" },
              { value: "off", label: "Pause" },
            ]}
          />
          <p className="mt-1.5 text-xs text-muted">
            {choice === "auto"
              ? `Auto means ${auto === "daily" ? "daily, because it is critical, overdue or due within 3 days" : "weekly, because it isn't pressing"}.`
              : choice === "off"
                ? "It stays off both lists until you turn it back on."
                : `It comes up on the ${choice} list.`}
          </p>
        </div>

        <div>
          <label className={label} htmlFor="next-on">
            Next follow-up on
          </label>
          <input id="next-on" type="date" className={`${field} max-w-48`} value={nextOn} onChange={(event) => setNextOn(event.target.value)} />
          <p className="mt-1.5 text-xs text-muted">
            {nextOn ? "" : "Left empty, it is worked out from the cadence. "}
            {preview ? (preview <= today ? "It is due for follow-up now." : `Comes up on ${formatDay(preview)}.`) : ""}
          </p>
        </div>

        <div>
          <label className={label} htmlFor="follow-note">
            What was asked or agreed
          </label>
          <textarea
            id="follow-note"
            rows={3}
            maxLength={1000}
            className={`${field} text-base`}
            value={note}
            placeholder={item.follow?.note ? `Last note: ${item.follow.note}` : "e.g. Asked SAI to send the DPR by Friday"}
            onChange={(event) => setNote(event.target.value)}
          />
          <p className="mt-1.5 text-xs text-muted">{PMUS[item.pmu].name} can read the notes you write here, including earlier ones, and the follow-up dates, on their &quot;How admin sees it&quot; tab. Write only what you are happy for them to see.</p>
        </div>

        <div>
          <span className={label}>Follow-up history</span>
          {log === null ? (
            <p className="text-sm text-muted">Loading…</p>
          ) : log.length === 0 ? (
            <p className="text-sm text-muted">No follow-ups logged yet.</p>
          ) : (
            <ol className="space-y-2">
              {log.map((entry) => (
                <li key={entry.id} className="rounded-lg border border-line px-3 py-2 text-sm">
                  <p className="text-xs text-muted">
                    {entry.by} · {relativeTime(entry.at)} ({entry.at.slice(0, 10)})
                  </p>
                  <p>{entry.note || "Followed up."}</p>
                </li>
              ))}
            </ol>
          )}
        </div>

        <a
          href={openInSheet(item)}
          onClick={(event) => {
            event.preventDefault();
            onClose();
            navigate(openInSheet(item));
          }}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent-ink underline underline-offset-2"
        >
          <ExternalLink className="h-4 w-4" aria-hidden /> Open it in {PMUS[item.pmu].name}&apos;s sheet to read or comment
        </a>
      </div>
    </Sheet>
  );
}
