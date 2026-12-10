import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, MessageSquare, MessageSquarePlus, Pencil, RotateCcw, Send, Trash2 } from "lucide-react";
import { commentCells, targetLabel, type Comment } from "@/lib/comments";
import { formatSheetDate, relativeTime } from "@/lib/dates";
import { dueDateOf, LAYOUT_COLUMNS, type FillCell, type Row } from "@/lib/sheet";
import type { Layout, UserId } from "@/lib/users";
import { RichText } from "./sheet-views";
import { btn, field, label, Sheet } from "./ui";

export interface CommentActions {
  me: UserId;
  /** Resolves to true once saved. */
  onAdd: (rowId: string, cell: FillCell | null, body: string) => Promise<boolean>;
  onResolve: (id: string, resolved: boolean) => void;
  onDelete: (id: string) => void;
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

function CommentItem({ comment, actions, layout, showTarget }: { comment: Comment; actions: CommentActions; layout: Layout; showTarget?: boolean }) {
  const resolved = Boolean(comment.resolvedAt);
  return (
    <li className={`flex gap-2.5 ${resolved ? "opacity-60" : ""}`}>
      <span
        aria-hidden
        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[11px] font-bold text-accent-ink"
      >
        {initials(comment.author)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-xs">
          <span className="font-semibold text-ink">{comment.author}</span>
          <time className="text-muted" dateTime={comment.createdAt} title={new Date(comment.createdAt).toLocaleString()}>
            {relativeTime(comment.createdAt)}
          </time>
          {showTarget && (
            <span className="rounded bg-raised px-1.5 py-0.5 font-medium text-muted">on {targetLabel(layout, comment.cell)}</span>
          )}
        </p>
        <p className="mt-0.5 whitespace-pre-wrap break-words text-sm leading-relaxed">{comment.body}</p>
        <div className="mt-1 flex flex-wrap items-center gap-1 text-xs">
          {resolved && <span className="mr-1 text-good">Resolved by {comment.resolvedBy}</span>}
          <button
            type="button"
            className="inline-flex min-h-8 items-center gap-1 rounded-md px-1.5 font-medium text-muted hover:bg-raised hover:text-ink"
            onClick={() => actions.onResolve(comment.id, !resolved)}
          >
            {resolved ? <RotateCcw className="h-3.5 w-3.5" aria-hidden /> : <Check className="h-3.5 w-3.5" aria-hidden />}
            {resolved ? "Reopen" : "Resolve"}
          </button>
          {comment.authorId === actions.me && (
            <button
              type="button"
              className="inline-flex min-h-8 items-center gap-1 rounded-md px-1.5 font-medium text-muted hover:bg-danger-soft hover:text-danger"
              onClick={() => window.confirm("Delete this comment?") && actions.onDelete(comment.id)}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

function Composer({
  placeholder,
  autoFocus,
  onPost,
  onCancel,
}: {
  placeholder: string;
  autoFocus?: boolean;
  onPost: (body: string) => Promise<boolean>;
  onCancel?: () => void;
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
        {onCancel && (
          <button type="button" className={`${btn.ghost} min-h-9`} onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="button" className={`${btn.primary} min-h-9`} disabled={!text.trim() || busy} onClick={post}>
          <Send className="h-4 w-4" aria-hidden /> {busy ? "Posting…" : "Comment"}
        </button>
      </div>
    </div>
  );
}

/** The comments on one target (a cell, or the whole row), with a way to add one. */
function Thread({
  comments,
  layout,
  actions,
  placeholder,
  open,
  onOpen,
  onPost,
  showAdd = true,
}: {
  comments: Comment[];
  layout: Layout;
  actions: CommentActions;
  placeholder: string;
  open: boolean;
  onOpen: (open: boolean) => void;
  onPost: (body: string) => Promise<boolean>;
  /** Off when the field's own header already has a comment button. */
  showAdd?: boolean;
}) {
  const [showResolved, setShowResolved] = useState(false);
  const active = comments.filter((c) => !c.resolvedAt);
  const resolved = comments.filter((c) => c.resolvedAt);
  return (
    <div className="mt-2 space-y-2">
      {active.length > 0 && (
        <ul className="space-y-3 rounded-xl border border-warn/30 bg-warn-soft/40 p-3">
          {active.map((c) => (
            <CommentItem key={c.id} comment={c} actions={actions} layout={layout} />
          ))}
        </ul>
      )}
      {resolved.length > 0 && (
        <div>
          <button
            type="button"
            className="inline-flex min-h-8 items-center gap-1 rounded-md px-1 text-xs font-medium text-muted hover:text-ink"
            aria-expanded={showResolved}
            onClick={() => setShowResolved((v) => !v)}
          >
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showResolved ? "rotate-180" : ""}`} aria-hidden />
            {resolved.length} resolved
          </button>
          {showResolved && (
            <ul className="mt-1 space-y-3 rounded-xl border border-line p-3">
              {resolved.map((c) => (
                <CommentItem key={c.id} comment={c} actions={actions} layout={layout} />
              ))}
            </ul>
          )}
        </div>
      )}
      {open ? (
        <Composer placeholder={placeholder} autoFocus onPost={onPost} onCancel={() => onOpen(false)} />
      ) : !showAdd ? null : (
        <button
          type="button"
          className="no-print inline-flex min-h-8 items-center gap-1.5 rounded-md px-1 text-xs font-semibold text-accent-ink hover:underline"
          onClick={() => onOpen(true)}
        >
          <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden /> {active.length ? "Reply" : "Add comment"}
        </button>
      )}
    </div>
  );
}

function cellValue(key: FillCell, row: Row, weekOf: string): string {
  switch (key) {
    case "days":
      return row.days === null ? "" : String(row.days);
    case "priority":
      return row.priority ?? "";
    case "due": {
      const due = dueDateOf(row, weekOf);
      return due ? formatSheetDate(due) : "";
    }
    default:
      return row[key];
  }
}

function fillOf(row: Row, key: FillCell): string {
  const fill = row.fills[key] ?? (row.highlight !== "none" ? row.highlight : null);
  if (fill && fill !== "none") return `hl-${fill}`;
  if (key === "priority" && row.priority) return `pr-${row.priority}`;
  return "bg-raised/70";
}

/** A row opened read-only: every cell as it is in the sheet, each with its own comments, then the row's. */
export function RowViewer({
  row,
  layout,
  weekOf,
  sectionName,
  serial,
  comments,
  focusCell,
  actions,
  onEdit,
  onClose,
}: {
  row: Row;
  layout: Layout;
  weekOf: string;
  sectionName: string;
  serial: number | null;
  comments: Comment[];
  focusCell: FillCell | null | undefined;
  actions: CommentActions;
  /** Set when this login may edit; opens the editor for this row. */
  onEdit?: () => void;
  onClose: () => void;
}) {
  // Tapping a cell scrolls to it; the button beside each title opens a comment box.
  const [composing, setComposing] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const cells = commentCells(layout);
  const tracker = layout === "tracker";

  useEffect(() => {
    if (focusCell === undefined) return;
    const el = rootRef.current?.querySelector(`[data-cell="${focusCell ?? "row"}"]`);
    requestAnimationFrame(() => el?.scrollIntoView({ block: "center", behavior: "smooth" }));
  }, [focusCell]);

  const forTarget = (cell: FillCell | null) => comments.filter((c) => c.cell === cell);
  // Short cells share a line; long text gets the full width. Status and next step sit side by side.
  const SHORT: FillCell[] = tracker ? ["owner", "responsibility", "days", "priority", "due"] : [];
  const PAIR: FillCell[] = ["status", "nextSteps"];
  const groups: FillCell[][] = [];
  for (const key of cells) {
    const kind = SHORT.includes(key) ? "short" : PAIR.includes(key) ? "pair" : "full";
    const last = groups.at(-1);
    const lastKind = last && (SHORT.includes(last[0]) ? "short" : PAIR.includes(last[0]) ? "pair" : "full");
    if (last && kind !== "full" && kind === lastKind) last.push(key);
    else groups.push([key]);
  }
  const open = comments.filter((c) => !c.resolvedAt).length;

  return (
    <Sheet
      title={`${tracker ? "Task" : "Activity"}${serial ? ` ${serial}` : ""}`}
      subtitle={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0">{sectionName}</span>
          {open > 0 && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-warn-soft px-2 py-0.5 text-xs font-semibold text-warn">
              <MessageSquare className="h-3 w-3" aria-hidden /> {open} open
            </span>
          )}
        </span>
      }
      onClose={onClose}
      footer={
        <div className="flex items-center gap-2">
          {onEdit && (
            <button type="button" className={`${btn.primary} min-h-11`} onClick={onEdit}>
              <Pencil className="h-4 w-4" aria-hidden /> Edit row
            </button>
          )}
          <button type="button" className={`${btn.secondary} min-h-11 ${onEdit ? "" : "flex-1 sm:flex-none sm:px-6"}`} onClick={onClose}>
            Close
          </button>
          <span className="ml-auto hidden text-xs text-muted sm:block">View only · comments save straight away</span>
        </div>
      }
    >
      <div ref={rootRef} className="space-y-3">
        {groups.map((group, i) => (
          <div key={i} className={group.length > 1 ? `grid gap-3 ${group.length > 2 ? "grid-cols-2 sm:grid-cols-3" : "sm:grid-cols-2"}` : ""}>
            {group.map((key) => {
              const value = cellValue(key, row, weekOf);
              const thread = forTarget(key);
              const openHere = thread.filter((c) => !c.resolvedAt).length;
              const header = targetLabel(layout, key);
              return (
                <section key={key} data-cell={key} className="min-w-0 scroll-mt-4">
                  <div className="mb-1 flex min-h-7 items-center gap-1">
                    <h3 className={`${label} mb-0 min-w-0 flex-1 break-words leading-snug`}>
                      {header}
                    </h3>
                    <button
                      type="button"
                      className={`no-print inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs font-semibold transition-colors ${
                        openHere ? "bg-warn-soft text-warn" : "text-muted hover:bg-raised hover:text-ink"
                      }`}
                      title={`Comment on ${header}`}
                      aria-label={`Comment on ${header}${openHere ? ` (${openHere} open)` : ""}`}
                      onClick={() => setComposing(key)}
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden />
                      {openHere > 0 && openHere}
                    </button>
                  </div>
                  <div className={`min-h-9 whitespace-pre-wrap break-words rounded-lg px-3 py-1.5 text-sm leading-relaxed ${fillOf(row, key)}`}>
                    {value ? (
                      <RichText text={value} className={key === "task" && row.text !== "normal" ? `tx-${row.text}` : ""} />
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </div>
                  {(thread.length > 0 || composing === key) && (
                    <Thread
                      comments={thread}
                      layout={layout}
                      actions={actions}
                      placeholder={`Comment on ${header}…`}
                      open={composing === key}
                      onOpen={(o) => setComposing(o ? key : null)}
                      showAdd={false}
                      onPost={async (body) => {
                        const ok = await actions.onAdd(row.id, key, body);
                        if (ok) setComposing(null);
                        return ok;
                      }}
                    />
                  )}
                </section>
              );
            })}
          </div>
        ))}

        <section data-cell="row" className="scroll-mt-4 rounded-xl border border-line p-3">
          <h3 className={`${label} mb-0 flex items-center gap-1.5`}>
            <MessageSquare className="h-3.5 w-3.5" aria-hidden /> Comments on the whole row
          </h3>
          <Thread
            comments={forTarget(null)}
            layout={layout}
            actions={actions}
            placeholder="Comment on this row…"
            open={composing === "row"}
            onOpen={(o) => setComposing(o ? "row" : null)}
            onPost={(body) => actions.onAdd(row.id, null, body)}
          />
        </section>
      </div>
    </Sheet>
  );
}

/** All comments on a row, for the bottom of the row editor, with a box to add one on any cell. */
export function RowComments({
  rowId,
  layout,
  comments,
  initialTarget,
  actions,
  bare = false,
}: {
  rowId: string;
  layout: Layout;
  comments: Comment[];
  initialTarget: FillCell | null;
  actions: CommentActions;
  /** Inside a container that already has a border and heading. */
  bare?: boolean;
}) {
  const [target, setTarget] = useState<FillCell | "row">(initialTarget ?? "row");
  const [showResolved, setShowResolved] = useState(false);
  const active = comments.filter((c) => !c.resolvedAt);
  const resolved = comments.filter((c) => c.resolvedAt);

  return (
    <section className={bare ? "p-3" : "rounded-xl border border-line p-3"} aria-label="Comments">
      {!bare && (
        <h3 className={`${label} flex items-center gap-1.5`}>
          <MessageSquare className="h-3.5 w-3.5" aria-hidden /> Comments
          {active.length > 0 && <span className="rounded-full bg-warn-soft px-1.5 text-warn">{active.length} open</span>}
        </h3>
      )}
      {active.length > 0 && (
        <ul className="mb-3 space-y-3">
          {active.map((c) => (
            <CommentItem key={c.id} comment={c} actions={actions} layout={layout} showTarget />
          ))}
        </ul>
      )}
      {resolved.length > 0 && (
        <div className="mb-3">
          <button
            type="button"
            className="inline-flex min-h-8 items-center gap-1 rounded-md px-1 text-xs font-medium text-muted hover:text-ink"
            aria-expanded={showResolved}
            onClick={() => setShowResolved((v) => !v)}
          >
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showResolved ? "rotate-180" : ""}`} aria-hidden />
            {resolved.length} resolved
          </button>
          {showResolved && (
            <ul className="mt-2 space-y-3">
              {resolved.map((c) => (
                <CommentItem key={c.id} comment={c} actions={actions} layout={layout} showTarget />
              ))}
            </ul>
          )}
        </div>
      )}
      <label className="mb-2 flex items-center gap-2 text-xs text-muted">
        <span className="shrink-0">Comment on</span>
        <select className={`${field} min-h-9 py-1`} value={target} onChange={(event) => setTarget(event.target.value as FillCell | "row")}>
          <option value="row">Whole row</option>
          {commentCells(layout).map((cell) => (
            <option key={cell} value={cell}>
              {targetLabel(layout, cell)}
            </option>
          ))}
        </select>
      </label>
      <Composer
        placeholder={`Comment on ${target === "row" ? "this row" : targetLabel(layout, target)}…`}
        onPost={(body) => actions.onAdd(rowId, target === "row" ? null : target, body)}
      />
    </section>
  );
}
