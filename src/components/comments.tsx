// Comments, the same for every login: a short preview in the sheet's Comments column, and the whole
// conversation in a side panel.
import { useState } from "react";
import { Check, ChevronDown, MessageSquare, MessageSquarePlus, RotateCcw, Send, Trash2 } from "lucide-react";
import { targetLabel, type Comment } from "@/lib/comments";
import { relativeTime } from "@/lib/dates";
import { USERS, type Layout, type UserId } from "@/lib/users";
import { btn, PmuBadge, Sheet } from "./ui";

export interface CommentActions {
  me: UserId;
  /** Resolves to true once saved. */
  onAdd: (rowId: string, body: string) => Promise<boolean>;
  /** Resolves or reopens a row's conversation as a whole. */
  onResolve: (ids: string[], resolved: boolean) => void;
  onDelete: (id: string) => void;
}

function Avatar({ comment }: { comment: Comment }) {
  const pmu = USERS[comment.authorId]?.pmu;
  if (pmu) return <PmuBadge pmu={pmu} size="sm" />;
  return (
    <span aria-hidden className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-[10px] font-bold text-on-accent">
      {comment.author}
    </span>
  );
}

/** What the Comments column shows for one row: the latest open comment, or a way to add the first. */
export function CommentPreview({
  comments,
  compact,
  serial,
  onOpen,
}: {
  comments: Comment[];
  /** A table shrunk to fit a phone has room for an icon and a count only. */
  compact: boolean;
  serial: number | null;
  onOpen: () => void;
}) {
  const open = comments.filter((c) => !c.resolvedAt);
  const resolved = comments.length - open.length;
  const latest = open.at(-1);
  const name = `Comments on row ${serial ?? ""}${open.length ? ` (${open.length} open)` : ""}`;

  if (compact) {
    return (
      <button type="button" className="inline-flex items-center gap-0.5 rounded font-semibold text-accent-ink" aria-label={name} onClick={onOpen}>
        {latest ? <MessageSquare className="h-4 w-4" aria-hidden /> : <MessageSquarePlus className="h-4 w-4" aria-hidden />}
        {open.length > 0 && open.length}
      </button>
    );
  }

  if (!latest) {
    return (
      <button
        type="button"
        aria-label={name}
        onClick={onOpen}
        className="no-print inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-left text-xs font-medium text-muted transition-colors hover:bg-raised hover:text-accent-ink"
      >
        {resolved ? <Check className="h-3.5 w-3.5 text-good" aria-hidden /> : <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden />}
        {resolved ? `${resolved} resolved` : "Add comment"}
      </button>
    );
  }

  const more = [open.length > 1 && `${open.length - 1} more`, resolved > 0 && `${resolved} resolved`].filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      aria-label={name}
      onClick={onOpen}
      className="block w-full rounded-xl border border-line bg-raised/60 p-2.5 text-left transition-colors hover:border-accent hover:bg-accent-soft/40"
    >
      <span className="flex items-center gap-2">
        <Avatar comment={latest} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-semibold text-ink">{latest.author}</span>
          <span className="block text-[11px] text-muted">{relativeTime(latest.createdAt)}</span>
        </span>
      </span>
      <span className="mt-1.5 line-clamp-2 break-words text-[13px] leading-snug text-ink">{latest.body}</span>
      {more && <span className="mt-1 block text-[11px] font-semibold text-accent-ink">{more}</span>}
    </button>
  );
}

function Composer({
  placeholder,
  autoFocus,
  onPost,
}: {
  placeholder: string;
  autoFocus?: boolean;
  onPost: (body: string) => Promise<boolean>;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const post = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    if (await onPost(text.trim())) setText("");
    setBusy(false);
  };
  return (
    <div className="rounded-xl border border-line bg-surface p-2 focus-within:border-accent">
      <textarea
        className="block max-h-60 min-h-16 w-full resize-none bg-transparent px-1 text-sm leading-relaxed outline-none [field-sizing:content]"
        placeholder={placeholder}
        value={text}
        maxLength={2000}
        autoFocus={autoFocus}
        aria-label={placeholder}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            event.stopPropagation();
            void post();
          }
        }}
      />
      <div className="mt-1 flex items-center justify-end gap-1">
        <button type="button" className={`${btn.primary} min-h-9`} disabled={!text.trim() || busy} onClick={post}>
          <Send className="h-4 w-4" aria-hidden /> {busy ? "Posting…" : "Comment"}
        </button>
      </div>
    </div>
  );
}

function Bubble({ comment, actions, layout }: { comment: Comment; actions: CommentActions; layout: Layout }) {
  const mine = comment.authorId === actions.me;
  return (
    <li className={`flex items-start gap-2.5 ${mine ? "flex-row-reverse" : ""} ${comment.resolvedAt ? "opacity-60" : ""}`}>
      <Avatar comment={comment} />
      <div className={`flex min-w-0 max-w-[85%] flex-col ${mine ? "items-end" : "items-start"}`}>
        <p className="flex flex-wrap items-baseline gap-x-2 text-xs">
          <span className="font-semibold text-ink">{comment.author}</span>
          <time className="text-muted" dateTime={comment.createdAt} title={new Date(comment.createdAt).toLocaleString()}>
            {relativeTime(comment.createdAt)}
          </time>
          {comment.cell && <span className="rounded bg-raised px-1.5 py-0.5 font-medium text-muted">on {targetLabel(layout, comment.cell)}</span>}
        </p>
        <p
          className={`mt-1 whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
            mine ? "rounded-tr-sm bg-accent-soft" : "rounded-tl-sm bg-raised"
          }`}
        >
          {comment.body}
        </p>
        {mine && (
          <button
            type="button"
            aria-label="Delete this comment"
            title="Delete"
            className="mt-0.5 inline-flex min-h-8 items-center rounded-md px-1.5 text-muted transition-colors hover:bg-danger-soft hover:text-danger"
            onClick={() => window.confirm("Delete this comment?") && actions.onDelete(comment.id)}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
      </div>
    </li>
  );
}

/** One row's conversation, with the box to write in pinned underneath. */
export function CommentPanel({
  rowId,
  title,
  subtitle,
  comments,
  layout,
  actions,
  onClose,
}: {
  rowId: string;
  title: string;
  subtitle: string;
  comments: Comment[];
  layout: Layout;
  actions: CommentActions;
  onClose: () => void;
}) {
  const [showResolved, setShowResolved] = useState(false);
  const open = comments.filter((c) => !c.resolvedAt);
  const resolved = comments.filter((c) => c.resolvedAt);
  const lastResolved = [...resolved].sort((a, b) => a.resolvedAt!.localeCompare(b.resolvedAt!)).at(-1);
  const settle = (list: Comment[], value: boolean) => actions.onResolve(list.map((c) => c.id), value);
  // One button for the whole conversation: Resolve while any comment is open, then Reopen.
  const settleButton = comments.length > 0 && (
    <button type="button" className={`${btn.secondary} min-h-9`} onClick={() => (open.length ? settle(open, true) : settle(resolved, false))}>
      {open.length ? <Check className="h-4 w-4" aria-hidden /> : <RotateCcw className="h-4 w-4" aria-hidden />}
      {open.length ? "Resolve" : "Reopen"}
    </button>
  );
  return (
    <Sheet
      title={title}
      subtitle={subtitle}
      actions={settleButton}
      onClose={onClose}
      footer={<Composer placeholder="Add a comment…" autoFocus onPost={(body) => actions.onAdd(rowId, body)} />}
    >
      {resolved.length > 0 && (
        <div className="mb-4">
          <button
            type="button"
            className="inline-flex min-h-8 items-center gap-1 rounded-md px-1 text-xs font-medium text-muted hover:text-ink"
            aria-expanded={showResolved}
            onClick={() => setShowResolved((v) => !v)}
          >
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showResolved ? "rotate-180" : ""}`} aria-hidden />
            {resolved.length} resolved by {lastResolved?.resolvedBy}
          </button>
          {showResolved && (
            <ul className="mt-2 space-y-4 border-b border-line pb-4">
              {resolved.map((c) => (
                <Bubble key={c.id} comment={c} actions={actions} layout={layout} />
              ))}
            </ul>
          )}
        </div>
      )}
      {open.length > 0 ? (
        <ul className="space-y-4">
          {open.map((c) => (
            <Bubble key={c.id} comment={c} actions={actions} layout={layout} />
          ))}
        </ul>
      ) : (
        <p className="py-6 text-center text-sm text-muted">No open comments. Write one below.</p>
      )}
    </Sheet>
  );
}
