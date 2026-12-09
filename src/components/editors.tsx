import { useRef, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bold,
  CalendarDays,
  Check,
  ChevronDown,
  CircleCheckBig,
  Copy,
  ListPlus,
  MessageSquare,
  PaintBucket,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import type { Comment } from "@/lib/comments";
import { addDays, daysBetween, formatDay, formatSheetDate } from "@/lib/dates";
import {
  dueDateOf,
  hasColumn,
  HIGHLIGHT_LABEL,
  HIGHLIGHTS,
  isDone,
  PRIORITIES,
  SECTION_NAME,
  TEXT_STYLE_LABEL,
  TEXT_STYLES,
  type FillCell,
  type Highlight,
  type Row,
  type RowFields,
  type Section,
} from "@/lib/sheet";
import type { Layout } from "@/lib/users";
import { RowComments, type CommentActions } from "./comments";
import { btn, field, label, Sheet } from "./ui";

export type RowAction = "up" | "down" | "insertBelow" | "duplicate" | "delete";

const area = `${field} min-h-16 max-h-80 resize-y leading-relaxed [field-sizing:content]`;

function Swatches({ value, onPick, label: aria }: { value: Highlight; onPick: (value: Highlight) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={aria}>
      {HIGHLIGHTS.map((highlight) => (
        <button
          key={highlight}
          type="button"
          role="radio"
          aria-checked={value === highlight}
          title={HIGHLIGHT_LABEL[highlight]}
          aria-label={HIGHLIGHT_LABEL[highlight]}
          onClick={() => onPick(highlight)}
          className={`relative h-9 w-9 rounded-full border border-line-strong/50 transition-transform hover:scale-105 aria-checked:ring-2 aria-checked:ring-accent aria-checked:ring-offset-2 aria-checked:ring-offset-surface ${
            highlight === "none" ? "bg-surface" : `hl-${highlight}`
          }`}
        >
          {highlight === "none" && <span aria-hidden className="absolute inset-x-2 top-1/2 h-px -rotate-45 bg-line-strong" />}
        </button>
      ))}
    </div>
  );
}

/** A field with its own cell colour and, for text, a bold button: the formatting the PMU sheets use. */
function CellField({
  title,
  fill,
  onFill,
  onBold,
  hint,
  children,
}: {
  title: string;
  fill?: Highlight;
  onFill?: (value: Highlight) => void;
  onBold?: () => void;
  hint?: ReactNode;
  children: ReactNode;
}) {
  const [picking, setPicking] = useState(false);
  return (
    <div>
      <div className="mb-1 flex min-h-8 items-center gap-1">
        <span className={`${label} mb-0 flex-1`}>{title}</span>
        {onBold && (
          <button
            type="button"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink"
            title="Bold the selected words"
            aria-label={`Bold the selected words in ${title}`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onBold}
          >
            <Bold className="h-4 w-4" />
          </button>
        )}
        {onFill && (
          <button
            type="button"
            aria-expanded={picking}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted hover:bg-raised hover:text-ink ${
              picking ? "bg-raised text-ink" : ""
            }`}
            title="Cell colour"
            onClick={() => setPicking((v) => !v)}
          >
            <PaintBucket className="h-4 w-4" aria-hidden />
            <span
              aria-hidden
              className={`h-3.5 w-3.5 rounded-full border border-line-strong/60 ${fill && fill !== "none" ? `hl-${fill}` : "bg-surface"}`}
            />
            <span className="sr-only">Cell colour for {title}</span>
          </button>
        )}
      </div>
      {picking && onFill && (
        <div className="animate-rise mb-2 rounded-lg border border-line bg-raised/60 p-2">
          <Swatches
            value={fill ?? "none"}
            label={`Cell colour for ${title}`}
            onPick={(value) => {
              onFill(value);
              setPicking(false);
            }}
          />
        </div>
      )}
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </div>
  );
}

/** Wraps the selected words in **…**, or removes the markers if they are already there. */
export function toggleBold(el: HTMLTextAreaElement | null, value: string, set: (value: string) => void) {
  if (!el) return;
  let { selectionStart: start, selectionEnd: end } = el;
  // Double-clicking a word also selects the space after it; bold only the words.
  while (start < end && /\s/.test(value[start])) start++;
  while (end > start && /\s/.test(value[end - 1])) end--;
  if (start === end) {
    // No selection: bold the word under the cursor.
    while (start > 0 && /\S/.test(value[start - 1])) start--;
    while (end < value.length && /\S/.test(value[end])) end++;
    if (start === end) return;
  }
  const before = value.slice(0, start);
  const picked = value.slice(start, end);
  const after = value.slice(end);
  let next: string;
  let selStart = start;
  let selEnd = end;
  if (before.endsWith("**") && after.startsWith("**")) {
    next = before.slice(0, -2) + picked + after.slice(2);
    selStart -= 2;
    selEnd -= 2;
  } else if (/^\*\*[\s\S]+\*\*$/.test(picked)) {
    next = before + picked.slice(2, -2) + after;
    selEnd -= 4;
  } else {
    next = `${before}**${picked}**${after}`;
    selStart += 2;
    selEnd += 2;
  }
  set(next);
  requestAnimationFrame(() => {
    el.focus();
    el.setSelectionRange(selStart, selEnd);
  });
}

type TextKey = "task" | "status" | "nextSteps" | "component";

export function RowEditor({
  row,
  isNew,
  layout,
  sections,
  sectionId: initialSection,
  weekOf,
  suggestions,
  position,
  comments,
  commentActions,
  focusCell = null,
  onSave,
  onAction,
  onClose,
}: {
  row: Row;
  isNew: boolean;
  layout: Layout;
  sections: Section[];
  sectionId: string;
  weekOf: string;
  suggestions: { owners: string[]; people: string[]; components: string[] };
  /** S.No. and whether the row can move up or down. */
  position: { serial: number | null; first: boolean; last: boolean };
  /** Existing rows only. */
  comments?: Comment[];
  commentActions?: CommentActions;
  focusCell?: FillCell | null;
  onSave: (fields: RowFields, sectionId: string) => void;
  onAction: (action: RowAction) => void;
  onClose: () => void;
}) {
  const { id: _id, ...initial } = row;
  void _id;
  const [draft, setDraft] = useState<RowFields>(initial);
  const [sectionId, setSectionId] = useState(initialSection);
  const refs = useRef<Partial<Record<TextKey, HTMLTextAreaElement | null>>>({});
  const edit = (change: Partial<RowFields>) => setDraft((value) => ({ ...value, ...change }));
  const has = (key: Parameters<typeof hasColumn>[1]) => hasColumn(layout, key);
  const tracker = layout === "tracker";

  const changed = JSON.stringify(draft) !== JSON.stringify(initial) || sectionId !== initialSection;
  const canSave = isNew ? draft.task.trim().length > 0 || draft.component.trim().length > 0 : changed;
  const due = dueDateOf(draft, weekOf);
  const done = isDone(draft);

  const fillProps = (key: FillCell) => ({
    fill: draft.fills[key],
    onFill: (value: Highlight) => {
      const fills = { ...draft.fills };
      if (value === "none") delete fills[key];
      else fills[key] = value;
      edit({ fills });
    },
  });
  const boldProps = (key: TextKey) => ({
    onBold: () => toggleBold(refs.current[key] ?? null, draft[key], (value) => edit({ [key]: value })),
  });

  const save = () => {
    if (!canSave) return onClose();
    onSave(
      {
        ...draft,
        component: draft.component.trim(),
        task: draft.task.trim(),
        status: draft.status.trim(),
        nextSteps: draft.nextSteps.trim(),
      },
      sectionId
    );
  };
  const confirmLeave = () => !changed || window.confirm("Discard your changes to this task?");
  const sectionName = SECTION_NAME[layout];

  const tool = "inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium text-muted transition-colors hover:bg-raised hover:text-ink disabled:opacity-35";
  const openComments = comments?.filter((c) => !c.resolvedAt).length ?? 0;

  return (
    <Sheet
      title={isNew ? (tracker ? "New task" : "New activity") : position.serial ? `${tracker ? "Task" : "Activity"} ${position.serial}` : "Task"}
      subtitle={sections.find((s) => s.id === sectionId)?.component}
      onClose={onClose}
      canClose={confirmLeave}
      toolbar={
        isNew ? undefined : (
          <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label="Row">
            <button
              type="button"
              onClick={() =>
                edit(
                  done
                    ? { highlight: "none", status: /^\s*(done|completed)\s*$/i.test(draft.status) ? "" : draft.status }
                    : { highlight: "green", status: draft.status.trim() ? draft.status : tracker ? "Done" : "Completed" }
                )
              }
              aria-pressed={done}
              className={`mr-1 inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition-colors ${
                done ? "border-good bg-good-soft text-good" : "border-line hover:bg-raised"
              }`}
            >
              {done ? <RotateCcw className="h-4 w-4" aria-hidden /> : <CircleCheckBig className="h-4 w-4" aria-hidden />}
              {done ? "Done · reopen" : "Mark done"}
            </button>
            <button type="button" className={tool} disabled={position.first} onClick={() => onAction("up")} title="Move up" aria-label="Move up">
              <ArrowUp className="h-4 w-4" />
            </button>
            <button type="button" className={tool} disabled={position.last} onClick={() => onAction("down")} title="Move down" aria-label="Move down">
              <ArrowDown className="h-4 w-4" />
            </button>
            <button type="button" className={tool} onClick={() => onAction("insertBelow")} title="Insert a row below" aria-label="Insert a row below">
              <ListPlus className="h-4 w-4" />
            </button>
            <button type="button" className={tool} onClick={() => onAction("duplicate")} title="Duplicate" aria-label="Duplicate">
              <Copy className="h-4 w-4" />
            </button>
            <button
              type="button"
              className={`${tool} hover:bg-danger-soft hover:text-danger`}
              onClick={() => onAction("delete")}
              title="Delete row"
              aria-label="Delete row"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        )
      }
      footer={
        <div className="flex items-center gap-2">
          <button
            type="button"
            className={`${btn.primary} min-h-11 flex-1 sm:flex-none sm:px-6`}
            disabled={isNew && !canSave}
            onClick={save}
          >
            <Check className="h-4 w-4" aria-hidden />
            {isNew ? "Add" : changed ? "Save changes" : "Done"}
          </button>
          <button type="button" className={`${btn.ghost} min-h-11`} onClick={() => confirmLeave() && onClose()}>
            Cancel
          </button>
          <span className="ml-auto hidden text-xs text-muted sm:block">Ctrl + Enter saves</span>
        </div>
      }
    >
      <div
        className="space-y-4"
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            save();
          }
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className={`${label} flex min-h-8 items-center`}>{sectionName}</span>
            <select className={field} value={sectionId} onChange={(event) => setSectionId(event.target.value)}>
              {sections.map((section) => (
                <option key={section.id} value={section.id}>
                  {section.component || `Untitled ${sectionName.toLowerCase()}`}
                </option>
              ))}
            </select>
          </label>

          {has("component") && (
            <CellField title="Component" {...fillProps("component")}>
              <input
                className={field}
                list="component-options"
                value={draft.component}
                maxLength={300}
                autoFocus={isNew}
                placeholder="e.g. CEO TOPS Meeting"
                onChange={(event) => edit({ component: event.target.value })}
              />
              <datalist id="component-options">
                {suggestions.components.map((value) => (
                  <option key={value} value={value} />
                ))}
              </datalist>
            </CellField>
          )}
        </div>

        <CellField title={tracker ? "Immediate action / task" : "Description"} {...fillProps("task")} {...boldProps("task")}>
          <textarea
            ref={(el) => {
              refs.current.task = el;
            }}
            className={`${area} min-h-16 text-[15px]`}
            value={draft.task}
            maxLength={4000}
            onChange={(event) => edit({ task: event.target.value })}
            autoFocus={isNew && tracker}
            placeholder={tracker ? "What needs to happen?" : "What is this activity about?"}
          />
        </CellField>

        {tracker && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <span className={`${label} flex min-h-8 items-center`}>Priority</span>
                <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Priority">
                  {PRIORITIES.map((priority) => (
                    <button
                      key={priority}
                      type="button"
                      role="radio"
                      aria-checked={draft.priority === priority}
                      onClick={() => edit({ priority: draft.priority === priority ? null : priority })}
                      className={`min-h-10 rounded-lg px-1 text-[13px] font-semibold transition-all ${
                        draft.priority === priority ? `pr-${priority} ring-2 ring-current` : "border border-line text-muted hover:bg-raised"
                      }`}
                    >
                      {priority}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="grid grid-cols-[5.5rem_1fr] gap-2">
                  <label className="block">
                    <span className={`${label} flex min-h-8 items-center`}>Days</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      className={field}
                      value={draft.days ?? ""}
                      onChange={(event) => {
                        const value = event.target.value === "" ? null : Math.trunc(Number(event.target.value));
                        edit({ days: value !== null && Number.isFinite(value) ? value : null, dueDate: null });
                      }}
                    />
                  </label>
                  <label className="block">
                    <span className={`${label} flex min-h-8 items-center`}>Expected date</span>
                    <input
                      type="date"
                      className={field}
                      value={due ?? ""}
                      onChange={(event) => {
                        const value = event.target.value || null;
                        // A picked date is kept as a day count, so it follows the sheet like the Excel formula.
                        edit(value ? { dueDate: null, days: daysBetween(weekOf, value) + 1 } : { dueDate: null, days: null });
                      }}
                    />
                  </label>
                </div>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
                  <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  {draft.dueDate
                    ? `Fixed date: ${formatSheetDate(draft.dueDate)}.`
                    : draft.days !== null
                      ? `${formatDay(weekOf, true)} + ${draft.days} days − 1`
                      : `Days count from ${formatDay(weekOf, true)}`}
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <CellField title="Task owner (department)" {...fillProps("owner")}>
                <input
                  className={field}
                  list="owner-options"
                  value={draft.owner}
                  maxLength={500}
                  onChange={(event) => edit({ owner: event.target.value })}
                />
              </CellField>
              <CellField title="Responsibility (officer / team)" {...fillProps("responsibility")}>
                <input
                  className={field}
                  list="people-options"
                  value={draft.responsibility}
                  maxLength={1000}
                  onChange={(event) => edit({ responsibility: event.target.value })}
                />
              </CellField>
              <datalist id="owner-options">
                {suggestions.owners.map((value) => (
                  <option key={value} value={value} />
                ))}
              </datalist>
              <datalist id="people-options">
                {suggestions.people.map((value) => (
                  <option key={value} value={value} />
                ))}
              </datalist>
            </div>
          </>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <CellField title={tracker ? "Status" : "Status (as on date)"} {...fillProps("status")} {...boldProps("status")}>
            <textarea
              ref={(el) => {
                refs.current.status = el;
              }}
              className={area}
              value={draft.status}
              maxLength={8000}
              onChange={(event) => edit({ status: event.target.value })}
              placeholder="Where things stand this week"
            />
          </CellField>

          <CellField title={tracker ? "Next steps" : "Next step"} {...fillProps("nextSteps")} {...boldProps("nextSteps")}>
            <textarea
              ref={(el) => {
                refs.current.nextSteps = el;
              }}
              className={area}
              value={draft.nextSteps}
              maxLength={8000}
              onChange={(event) => edit({ nextSteps: event.target.value })}
            />
          </CellField>
        </div>

        <details className="group rounded-xl border border-line">
          <summary className="flex min-h-11 list-none items-center gap-2 px-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
            <PaintBucket className="h-4 w-4 text-muted" aria-hidden />
            Row colour &amp; text style
            <span
              aria-hidden
              className={`ml-1 h-4 w-4 rounded-full border border-line-strong/60 ${draft.highlight !== "none" ? `hl-${draft.highlight}` : "bg-surface"}`}
            />
            <span className="text-xs font-normal text-muted">{TEXT_STYLE_LABEL[draft.text]}</span>
            <ChevronDown className="ml-auto h-4 w-4 text-muted transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="border-t border-line p-3">
            <span className={label}>Whole row colour</span>
            <Swatches value={draft.highlight} label="Whole row colour" onPick={(highlight) => edit({ highlight })} />
            <span className={`${label} mt-4`}>{tracker ? "Task" : "Description"} text</span>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Text style">
              {TEXT_STYLES.map((style) => (
                <button
                  key={style}
                  type="button"
                  role="radio"
                  aria-checked={draft.text === style}
                  onClick={() => edit({ text: style })}
                  className={`min-h-10 rounded-lg border border-line px-3 text-sm transition-colors hover:bg-raised aria-checked:border-accent aria-checked:bg-accent-soft ${
                    style === "normal" ? "" : `tx-${style}`
                  }`}
                >
                  {TEXT_STYLE_LABEL[style]}
                </button>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted">
              To colour one cell, use the <PaintBucket className="inline h-3 w-3" aria-label="paint bucket" /> beside it. To bold
              words, select them and press <Bold className="inline h-3 w-3" aria-label="Bold" />.
            </p>
          </div>
        </details>

        {!isNew && comments && commentActions && (
          <details className="group rounded-xl border border-line" open={openComments > 0 || focusCell !== null}>
            <summary className="flex min-h-11 list-none items-center gap-2 px-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
              <MessageSquare className="h-4 w-4 text-muted" aria-hidden />
              Comments
              {openComments > 0 ? (
                <span className="rounded-full bg-warn-soft px-2 text-xs text-warn">{openComments} open</span>
              ) : (
                comments.length > 0 && <span className="text-xs font-normal text-muted">{comments.length} resolved</span>
              )}
              <ChevronDown className="ml-auto h-4 w-4 text-muted transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="border-t border-line">
              <RowComments rowId={row.id} layout={layout} comments={comments} initialTarget={focusCell} actions={commentActions} bare />
            </div>
          </details>
        )}
      </div>
    </Sheet>
  );
}

export function SectionEditor({
  section,
  isNew,
  layout,
  first,
  last,
  onSave,
  onMove,
  onAddTask,
  onDelete,
  onClose,
}: {
  section: Section;
  isNew: boolean;
  layout: Layout;
  first: boolean;
  last: boolean;
  onSave: (component: string) => void;
  onMove: (direction: -1 | 1) => void;
  onAddTask: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(section.component);
  const trimmed = name.trim();
  const noun = SECTION_NAME[layout];
  const count = section.rows.length;

  return (
    <Sheet
      title={isNew ? `New ${noun.toLowerCase()}` : noun}
      subtitle={
        isNew
          ? layout === "tracker"
            ? "A group of tasks, shown as one merged cell"
            : "A heading band across the sheet, e.g. “Proposals/MoU”"
          : `${count} ${count === 1 ? "row" : "rows"}`
      }
      onClose={onClose}
      footer={
        <div className="flex gap-2">
          <button
            type="button"
            className={`${btn.primary} min-h-11 flex-1 sm:flex-none sm:px-6`}
            disabled={!trimmed}
            onClick={() => (trimmed === section.component ? onClose() : onSave(trimmed))}
          >
            <Check className="h-4 w-4" aria-hidden /> {isNew ? `Add ${noun.toLowerCase()}` : "Save"}
          </button>
          <button type="button" className={`${btn.ghost} min-h-11`} onClick={onClose}>
            Cancel
          </button>
        </div>
      }
    >
      <form
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (trimmed) onSave(trimmed);
        }}
      >
        <label className="block">
          <span className={label}>{noun} name</span>
          <input
            className={`${field} min-h-11 text-[15px]`}
            value={name}
            maxLength={300}
            autoFocus
            placeholder={layout === "tracker" ? "e.g. Talent Identification & Development" : "e.g. Meetings & Coordination"}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {!isNew && (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={btn.secondary} onClick={onAddTask}>
              <Plus className="h-4 w-4" aria-hidden /> Add row
            </button>
            <button type="button" className={btn.secondary} disabled={first} onClick={() => onMove(-1)}>
              <ArrowUp className="h-4 w-4" aria-hidden /> Move up
            </button>
            <button type="button" className={btn.secondary} disabled={last} onClick={() => onMove(1)}>
              <ArrowDown className="h-4 w-4" aria-hidden /> Move down
            </button>
            <button type="button" className={`${btn.danger} border border-danger/30`} onClick={onDelete}>
              <Trash2 className="h-4 w-4" aria-hidden /> Delete
            </button>
          </div>
        )}
        {!isNew && (
          <p className="flex items-start gap-2 text-xs text-muted">
            <Pencil className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            Renaming changes the heading for every row in this {noun.toLowerCase()}.
          </p>
        )}
      </form>
    </Sheet>
  );
}
