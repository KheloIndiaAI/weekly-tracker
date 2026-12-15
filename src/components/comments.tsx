// The Comments column: the super admin writes straight into the box, like any other cell. The PMUs read it there,
// and resolve a comment once it is dealt with.
import { useRef, useState, type ReactNode } from "react";
import { Check, MessageSquare, RotateCcw, X } from "lucide-react";
import { COMMENT_MAX, type Comment } from "@/lib/comments";
import { relativeTime } from "@/lib/dates";
import { SaveTick } from "./ui";

export interface CommentActions {
  /** Only the super admin writes and deletes in the column; every login that sees it resolves. */
  canWrite: boolean;
  /** Puts this text in the row's box; empty takes the comment away. Resolves to true once saved. */
  onSave: (rowId: string, body: string) => Promise<boolean>;
  /** Resolves or reopens the row's comment. */
  onResolve: (ids: string[], resolved: boolean) => void;
  onDelete: (id: string) => void;
}

const tool = "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-raised hover:text-ink";

/** One row's box in the Comments column. */
export function CommentCell({
  rowId,
  comments,
  actions,
  compact = false,
  serial,
  onOpenRow,
}: {
  rowId: string;
  comments: Comment[];
  actions: CommentActions;
  /** A table shrunk to fit a phone has room for an icon only; the box is then in the opened row. */
  compact?: boolean;
  serial: number | null;
  onOpenRow?: () => void;
}) {
  /** The text being typed; null while not typing. */
  const [draft, setDraft] = useState<string | null>(null);
  const saving = useRef(false);
  const cancelled = useRef(false);
  const open = comments.filter((c) => !c.resolvedAt);
  const latest = open.at(-1);
  const text = open.map((c) => c.body).join("\n\n");
  const settled = latest ? undefined : comments.at(-1);
  const name = `row ${serial ?? ""}`.trim();

  const start = (value: string) => {
    cancelled.current = false;
    setDraft(value);
  };

  const commit = async () => {
    if (draft === null || saving.current || cancelled.current) return;
    const next = draft.trim();
    if (next === text) return setDraft(null);
    saving.current = true;
    // The box stays open if saving fails, so nothing typed is lost.
    if (await actions.onSave(rowId, next)) setDraft(null);
    saving.current = false;
  };

  if (compact) {
    if (!actions.canWrite && comments.length === 0) return null;
    return (
      <button type="button" className="inline-flex min-h-10 w-full items-center justify-center text-accent-ink" aria-label={`Comment on ${name}`} onClick={onOpenRow}>
        {latest ? <MessageSquare className="h-4 w-4" aria-hidden /> : settled && <Check className="h-4 w-4 text-good" aria-hidden />}
      </button>
    );
  }

  if (draft !== null) {
    return (
      <div className="comment-editor">
        <textarea
          autoFocus
          value={draft}
          maxLength={COMMENT_MAX}
          aria-label={`Comment on ${name}`}
          title="Ctrl + Enter saves · Esc cancels"
          className="block min-h-14 w-full resize-none rounded-md bg-surface px-1.5 py-1 text-[13px] leading-snug text-ink outline-none ring-2 ring-accent [field-sizing:content]"
          onFocus={(event) => event.target.setSelectionRange(event.target.value.length, event.target.value.length)}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => void commit()}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              cancelled.current = true;
              setDraft(null);
            } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              event.stopPropagation();
              void commit();
            }
          }}
        />
        {/* On the left, away from Resolve and Delete, so a second click never lands on them. */}
        <div className="mt-1.5">
          <SaveTick onSave={() => void commit()} />
        </div>
      </div>
    );
  }

  /** Text that the super admin clicks to write over; for everyone else it just reads. */
  const box = (content: ReactNode, value: string, className: string) =>
    actions.canWrite ? (
      <button type="button" className={`block w-full cursor-text rounded-md text-left ${className}`} title="Click to write" onClick={() => start(value)}>
        {content}
      </button>
    ) : (
      <div className={className}>{content}</div>
    );

  if (latest) {
    return (
      <div className="comment-view">
        {box(text, text, "whitespace-pre-wrap break-words text-[13px] leading-snug text-ink")}
        <div className="mt-1 flex items-center gap-0.5 text-[11px] text-muted">
          <span className="min-w-0 flex-1 break-words">
            {latest.author} · {relativeTime(latest.createdAt)}
          </span>
          <span className="no-print inline-flex">
            <button type="button" className={`${tool} hover:text-good`} aria-label={`Resolve the comment on ${name}`} title="Resolve" onClick={() => actions.onResolve(open.map((c) => c.id), true)}>
              <Check className="h-4 w-4" aria-hidden />
            </button>
            {actions.canWrite && (
              <button
                type="button"
                className={`${tool} hover:bg-danger-soft hover:text-danger`}
                aria-label={`Delete the comment on ${name}`}
                title="Delete"
                onClick={() => window.confirm("Delete this comment?") && void actions.onSave(rowId, "")}
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            )}
          </span>
        </div>
      </div>
    );
  }

  if (settled) {
    return (
      <div className="comment-view">
        {box(settled.body, "", "break-words text-[13px] leading-snug text-muted")}
        <div className="mt-1 flex items-center gap-0.5 text-[11px] text-muted">
          <span className="inline-flex min-w-0 flex-1 items-center gap-1">
            <Check className="h-3.5 w-3.5 shrink-0 text-good" aria-hidden /> {/* Wraps in a narrow column, so who resolved it is never cut off. */}
            <span className="min-w-0">Resolved by {settled.resolvedBy}</span>
          </span>
          <span className="no-print inline-flex">
            <button type="button" className={tool} aria-label={`Reopen the comment on ${name}`} title="Reopen" onClick={() => actions.onResolve([settled.id], false)}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            </button>
            {actions.canWrite && (
              <button
                type="button"
                className={`${tool} hover:bg-danger-soft hover:text-danger`}
                aria-label={`Delete the comment on ${name}`}
                title="Delete"
                onClick={() => window.confirm("Delete this comment?") && actions.onDelete(settled.id)}
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            )}
          </span>
        </div>
      </div>
    );
  }

  // Nothing yet: the box is blank. A click starts the comment.
  if (!actions.canWrite) return null;
  return <button type="button" className="comment-blank no-print block min-h-12 w-full cursor-text rounded-md hover:bg-raised/60" aria-label={`Add a comment on ${name}`} onClick={() => start("")} />;
}
