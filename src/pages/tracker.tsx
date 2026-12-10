import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Eye,
  FileDown,
  FileUp,
  FolderPlus,
  LayoutGrid,
  LoaderCircle,
  MoreHorizontal,
  PencilLine,
  Plus,
  Printer,
  Sparkles,
  Search,
  Sheet as SheetIcon,
  Trash2,
  X,
} from "lucide-react";
import { RowViewer, type CommentActions } from "@/components/comments";
import { RowEditor, SectionEditor, type RowAction } from "@/components/editors";
import { SheetCards, SheetTable } from "@/components/sheet-views";
import { useToast } from "@/components/toast";
import { btn, card, Empty, field, label, Menu, MenuItem, PmuBadge, Segmented, Sheet } from "@/components/ui";
import { api } from "@/lib/api";
import { indexComments, type Comment } from "@/lib/comments";
import { addDays, daysBetween, formatDay, formatSheetDate, relativeTime, todayISO, weekRange, weekTitle } from "@/lib/dates";
import { exportFileName, exportWorkbook, importWorkbook, type ImportResult } from "@/lib/excel";
import { setQuery, useSearch } from "@/lib/router";
import {
  applyOp,
  blankRow,
  dueTone,
  findRow,
  isDone,
  newId,
  PRIORITIES,
  SECTION_NAME,
  serials,
  weekStats,
  type FillCell,
  type Op,
  type Priority,
  type Row,
  type RowFields,
  type Section,
  type Week,
} from "@/lib/sheet";
import { canEdit, PMUS, type PmuId, type User } from "@/lib/users";
import { AddToSheet } from "@/components/add-to-sheet";
import type { DraftRow, RowUpdate } from "@/lib/ai-rows";

type Filter = "all" | "open" | "done" | "overdue" | "commented" | Priority;
type ViewMode = "sheet" | "cards";

const VIEW_KEY = "view-mode";
const PHONE_VIEW_KEY = "view-mode-phone";
const ZOOM_KEY = "sheet-zoom";
/** Text sizes for the whole-sheet view on phones, smallest first. */
const ZOOMS = [0.4, 0.5, 0.62, 0.78];
/** Per PMU: whether its own login last chose Edit or View. */
const accessKey = (pmu: PmuId) => `access:${pmu}`;

type Editing =
  /** cell: the column tapped. edit: open the editor even in View mode (from the viewer's Edit button). */
  | { kind: "row"; rowId: string; cell?: FillCell | null; edit?: boolean }
  | { kind: "newRow"; sectionId: string; index: number; row: Row }
  | { kind: "section"; sectionId: string }
  | { kind: "newSection" }
  | { kind: "newWeek" }
  | { kind: "import" }
  | { kind: "addNote" }
  | null;

function matches(row: Row, query: string): boolean {
  if (!query) return true;
  const hay = [row.component, row.task, row.owner, row.responsibility, row.status, row.nextSteps, row.priority ?? ""]
    .join("\n")
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => hay.includes(word));
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function useToday() {
  const [today, setToday] = useState(todayISO);
  useEffect(() => {
    const timer = setInterval(() => setToday(todayISO()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return today;
}

export function TrackerPage({ pmu, user }: { pmu: PmuId; user: User }) {
  const info = PMUS[pmu];
  const editable = canEdit(user, pmu);
  const layout = info.layout;
  const tracker = layout === "tracker";
  const { show, fail } = useToast();
  const today = useToday();

  const [weeks, setWeeks] = useState<string[] | null>(null);
  const [week, setWeek] = useState<Week | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<"idle" | "saving" | "error">("idle");
  const [editing, setEditing] = useState<Editing>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [query, setQueryText] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [narrow, setNarrow] = useState(() => window.matchMedia("(max-width: 767px)").matches);
  // Phones remember their own choice, and start on the whole sheet fitted to the screen.
  const viewKey = narrow ? PHONE_VIEW_KEY : VIEW_KEY;
  const [view, setView] = useState<ViewMode | null>(() => {
    const saved = localStorage.getItem(window.matchMedia("(max-width: 767px)").matches ? PHONE_VIEW_KEY : VIEW_KEY);
    return saved === "sheet" || saved === "cards" ? saved : null;
  });
  const [zoom, setZoom] = useState(() => {
    const saved = Number(localStorage.getItem(ZOOM_KEY));
    // Wider sheets start smaller, so more of the columns have room.
    return ZOOMS.includes(saved) ? saved : PMUS[pmu].layout === "tracker" ? 0.4 : 0.5;
  });
  const [access, setAccess] = useState<"edit" | "view">(() =>
    editable && localStorage.getItem(accessKey(pmu)) !== "view" ? "edit" : "view"
  );
  const readOnly = !editable || access === "view";
  const [comments, setComments] = useState<Comment[]>([]);

  const weekRef = useRef(week);
  weekRef.current = week;
  const queue = useRef<{ weekOf: string; ops: Op[] }[]>([]);
  const sending = useRef(false);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const onChange = () => setNarrow(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  const mode: ViewMode = view ?? "sheet";

  const flash = (id: string) => {
    setFlashId(id);
    setTimeout(() => setFlashId((current) => (current === id ? null : current)), 1700);
  };

  // Arriving from the admin's lists, or from "How admin sees it": show which row was meant.
  const search = useSearch();
  useEffect(() => {
    const wanted = new URLSearchParams(search).get("row");
    if (!wanted || !week) return;
    setQuery("row", null);
    setTimeout(() => flash(wanted), 400);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, week]);

  // ---------- Loading ----------

  const loadWeek = useCallback(
    async (weekOf: string | null) => {
      if (!weekOf) {
        setWeek(null);
        setComments([]);
        setQuery("week", null);
        return;
      }
      try {
        const [{ week: loaded }, { comments: notes }] = await Promise.all([
          api<{ week: Week }>(`/api/pmus/${pmu}/weeks/${weekOf}`),
          api<{ comments: Comment[] }>(`/api/pmus/${pmu}/weeks/${weekOf}/comments`),
        ]);
        setWeek(loaded);
        setComments(notes);
        setQuery("week", loaded.weekOf);
      } catch (err) {
        fail(err);
      }
    },
    [pmu, fail]
  );

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { weeks: list } = await api<{ weeks: string[] }>(`/api/pmus/${pmu}/weeks`);
        if (!live) return;
        setWeeks(list);
        const asked = new URLSearchParams(window.location.search).get("week");
        await loadWeek(asked && list.includes(asked) ? asked : (list[0] ?? null));
      } catch (err) {
        fail(err);
        setWeeks([]);
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [pmu, loadWeek, fail]);

  // Picks up changes made by others: on returning to the tab and every 30 seconds while it is open.
  useEffect(() => {
    const refresh = async () => {
      const current = weekRef.current;
      if (document.visibilityState !== "visible" || !current) return;
      api<{ comments: Comment[] }>(`/api/pmus/${pmu}/weeks/${current.weekOf}/comments`)
        .then(({ comments: notes }) => weekRef.current?.weekOf === current.weekOf && setComments(notes))
        .catch(() => undefined);
      if (sending.current || queue.current.length) return;
      try {
        const [{ week: latest }, { weeks: list }] = await Promise.all([
          api<{ week: Week }>(`/api/pmus/${pmu}/weeks/${current.weekOf}`),
          api<{ weeks: string[] }>(`/api/pmus/${pmu}/weeks`),
        ]);
        setWeeks(list);
        if (!sending.current && !queue.current.length && weekRef.current?.weekOf === latest.weekOf && latest.updatedAt !== weekRef.current.updatedAt) {
          setWeek(latest);
        }
      } catch {
        // Offline or deleted: the next change will say so.
      }
    };
    const timer = setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [pmu]);

  // ---------- Saving ----------

  const flush = useCallback(async () => {
    if (sending.current || queue.current.length === 0) return;
    const { weekOf } = queue.current[0];
    const batch: Op[] = [];
    while (queue.current.length && queue.current[0].weekOf === weekOf) batch.push(...queue.current.shift()!.ops);
    sending.current = true;
    setSaving("saving");
    try {
      const { week: saved } = await api<{ week: Week }>(`/api/pmus/${pmu}/weeks/${weekOf}`, "PATCH", { ops: batch });
      sending.current = false;
      if (queue.current.length === 0) {
        if (weekRef.current?.weekOf === saved.weekOf) setWeek(saved);
        setSaving("idle");
      } else {
        void flush();
      }
    } catch (err) {
      sending.current = false;
      queue.current = [];
      setSaving("error");
      fail(err);
      void loadWeek(weekOf);
    }
  }, [pmu, fail, loadWeek]);

  const dispatch = useCallback(
    (...ops: Op[]) => {
      const current = weekRef.current;
      if (!current || ops.length === 0) return;
      setWeek((w) => (w ? { ...w, sections: ops.reduce(applyOp, w.sections) } : w));
      queue.current.push({ weekOf: current.weekOf, ops });
      void flush();
    },
    [flush]
  );

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (sending.current || queue.current.length) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  // ---------- Comments ----------

  const commentActions: CommentActions = {
    me: user.id,
    onAdd: async (rowId, cell, body) => {
      const weekOf = weekRef.current?.weekOf;
      if (!weekOf) return false;
      try {
        const { comment } = await api<{ comment: Comment }>(`/api/pmus/${pmu}/weeks/${weekOf}/comments`, "POST", { rowId, cell, body });
        setComments((list) => [...list, comment]);
        return true;
      } catch (err) {
        fail(err);
        return false;
      }
    },
    onResolve: async (id, resolved) => {
      try {
        const { comment } = await api<{ comment: Comment }>(`/api/pmus/${pmu}/comments/${id}`, "PATCH", { resolved });
        setComments((list) => list.map((c) => (c.id === id ? comment : c)));
        show(resolved ? "Comment resolved" : "Comment reopened");
      } catch (err) {
        fail(err);
      }
    },
    onDelete: async (id) => {
      try {
        await api(`/api/pmus/${pmu}/comments/${id}`, "DELETE");
        setComments((list) => list.filter((c) => c.id !== id));
      } catch (err) {
        fail(err);
      }
    },
  };
  const notes = useMemo(() => indexComments(comments), [comments]);
  const openComments = comments.filter((c) => !c.resolvedAt && findRow(week?.sections ?? [], c.rowId)).length;

  const switchAccess = (value: "edit" | "view") => {
    setAccess(value);
    localStorage.setItem(accessKey(pmu), value);
    setEditing(null);
  };

  // ---------- Derived ----------

  const serial = useMemo(() => serials(week?.sections ?? []), [week]);
  const stats = useMemo(() => (week ? weekStats(week, today) : null), [week, today]);
  const suggestions = useMemo(() => {
    const rows = week?.sections.flatMap((s) => s.rows) ?? [];
    const unique = (values: string[]) => [...new Set(values.map((v) => v.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    return {
      owners: unique(rows.map((r) => r.owner)),
      people: unique(rows.map((r) => r.responsibility)),
      components: unique(rows.map((r) => r.component)),
    };
  }, [week]);

  const filtered = query.trim() !== "" || filter !== "all";
  const visible = useMemo(() => {
    if (!week) return [];
    if (!filtered) return week.sections;
    const keep = (row: Row) => {
      if (!matches(row, query.trim())) return false;
      switch (filter) {
        case "all":
          return true;
        case "open":
          return !isDone(row);
        case "done":
          return isDone(row);
        case "overdue":
          return dueTone(row, week.weekOf, today) === "overdue";
        case "commented":
          return (notes.openByRow.get(row.id) ?? 0) > 0;
        default:
          return row.priority === filter && !isDone(row);
      }
    };
    return week.sections.map((s) => ({ ...s, rows: s.rows.filter(keep) })).filter((s) => s.rows.length > 0);
  }, [week, query, filter, filtered, today, notes]);
  const visibleCount = visible.reduce((n, s) => n + s.rows.length, 0);

  // ---------- Actions ----------

  const sectionsOf = () => weekRef.current?.sections ?? [];

  const startNewRow = (sectionId?: string, index?: number, patch: Partial<RowFields> = {}) => {
    const sections = sectionsOf();
    if (sections.length === 0) {
      setEditing({ kind: "newSection" });
      return;
    }
    const target = sections.find((s) => s.id === sectionId) ?? sections[sections.length - 1];
    setEditing({ kind: "newRow", sectionId: target.id, index: index ?? target.rows.length, row: blankRow(patch) });
  };

  const saveRow = (rowId: string, fields: RowFields, sectionId: string) => {
    const found = findRow(sectionsOf(), rowId);
    if (!found) return;
    const ops: Op[] = [{ type: "updateRow", rowId, patch: fields }];
    if (found.section.id !== sectionId) {
      const target = sectionsOf().find((s) => s.id === sectionId);
      ops.push({ type: "moveRow", rowId, sectionId, index: target?.rows.length ?? 0 });
    }
    dispatch(...ops);
    setEditing(null);
    flash(rowId);
  };

  /**
   * Puts what a note says on the sheet: new rows (with any new groups they need) and changes to rows already
   * there. Offers to take it all back. Returns how many changes it made.
   */
  const applyNote = ({ rows: drafts, updates }: { rows: DraftRow[]; updates: RowUpdate[] }): number => {
    const current = weekRef.current;
    if (!current) return 0;
    const name = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
    const groups = new Map(current.sections.map((s) => [name(s.component), s.id]));
    const lengths = new Map(current.sections.map((s) => [s.id, s.rows.length]));
    let sectionCount = current.sections.length;
    const ops: Op[] = [];
    const undo: Op[] = [];
    const added: string[] = [];

    const sectionFor = (group: string): string => {
      const known = groups.get(name(group));
      if (known) return known;
      // A note with no clear group goes under the last one, or a new "Notes" group on an empty sheet.
      if (!name(group) && current.sections.length + groups.size > 0 && sectionCount > 0) return [...groups.values()].at(-1)!;
      const section: Section = { id: newId(), component: group.trim() || "Notes", rows: [] };
      ops.push({ type: "addSection", index: sectionCount++, section });
      undo.push({ type: "deleteSection", sectionId: section.id });
      groups.set(name(section.component), section.id);
      lengths.set(section.id, 0);
      return section.id;
    };

    for (const draft of drafts) {
      const sectionId = sectionFor(draft.group);
      const days = draft.dueDate ? daysBetween(current.weekOf, draft.dueDate) + 1 : null;
      const row = blankRow({
        component: tracker ? "" : draft.component,
        task: draft.task,
        owner: tracker ? draft.owner : "",
        responsibility: tracker ? draft.responsibility : "",
        priority: tracker ? draft.priority : null,
        // A date on or after the sheet's date is kept as a day count, like the Excel formula; an earlier one stays fixed.
        days: tracker && days !== null && days >= 1 ? days : null,
        dueDate: tracker && draft.dueDate && (days ?? 0) < 1 ? draft.dueDate : null,
        status: draft.status,
        nextSteps: draft.nextSteps,
      });
      const index = lengths.get(sectionId) ?? 0;
      lengths.set(sectionId, index + 1);
      ops.push({ type: "addRow", sectionId, index, row });
      undo.unshift({ type: "deleteRow", rowId: row.id });
      added.push(row.id);
    }

    // Changes to existing rows. Each is worked out from the row as it is now, and several about one row stack up.
    const working = new Map<string, Row>();
    const changed: string[] = [];
    for (const update of updates) {
      const found = findRow(current.sections, update.rowId);
      if (!found) continue;
      const row = working.get(update.rowId) ?? found.row;
      const patch: Partial<RowFields> = {};
      if (update.status) {
        // Activity sheets keep a running status, so new developments go after it; the tracker replaces it.
        const has = row.status && name(row.status).includes(name(update.status));
        if (!has) patch.status = tracker || !row.status.trim() ? update.status : `${row.status.trim()}
${update.status}`;
      }
      if (update.nextSteps && update.nextSteps !== row.nextSteps) patch.nextSteps = update.nextSteps;
      if (tracker) {
        if (update.owner && update.owner !== row.owner) patch.owner = update.owner;
        if (update.responsibility && update.responsibility !== row.responsibility) patch.responsibility = update.responsibility;
        if (update.priority && update.priority !== row.priority) patch.priority = update.priority;
        if (update.dueDate) {
          const days = daysBetween(current.weekOf, update.dueDate) + 1;
          if (days >= 1) Object.assign(patch, { days, dueDate: null });
          else Object.assign(patch, { days: null, dueDate: update.dueDate });
        }
      }
      const keys = Object.keys(patch) as (keyof RowFields)[];
      if (keys.length === 0) continue;
      const before = found.row;
      working.set(update.rowId, { ...row, ...patch });
      ops.push({ type: "updateRow", rowId: update.rowId, patch });
      // Undo puts back what the row held before the note, once per cell however many updates touched it.
      const undoPatch = Object.fromEntries(keys.map((key) => [key, before[key]]));
      undo.push({ type: "updateRow", rowId: update.rowId, patch: undoPatch as Partial<RowFields> });
      if (!changed.includes(update.rowId)) changed.push(update.rowId);
    }

    if (ops.length === 0) return 0;
    dispatch(...ops);
    setFilter("all");
    setQueryText("");
    flash(changed[0] ?? added[0]);
    const parts = [
      added.length > 0 && `Added ${added.length} ${added.length === 1 ? "row" : "rows"}`,
      changed.length > 0 && `${added.length > 0 ? "updated" : "Updated"} ${changed.length} ${changed.length === 1 ? "row" : "rows"}`,
    ].filter(Boolean);
    show(`${parts.join(" and ")}`, () => dispatch(...undo));
    return added.length + changed.length;
  };

  const rowAction = (rowId: string, action: RowAction) => {
    const sections = sectionsOf();
    const found = findRow(sections, rowId);
    if (!found) return;
    const { section, row, index } = found;
    const sectionIndex = sections.indexOf(section);
    switch (action) {
      case "up":
      case "down": {
        const step = action === "up" ? -1 : 1;
        if (index + step >= 0 && index + step < section.rows.length) {
          dispatch({ type: "moveRow", rowId, sectionId: section.id, index: index + step });
        } else {
          const neighbour = sections[sectionIndex + step];
          if (neighbour) dispatch({ type: "moveRow", rowId, sectionId: neighbour.id, index: step < 0 ? neighbour.rows.length : 0 });
        }
        flash(rowId);
        break;
      }
      case "insertBelow":
        startNewRow(section.id, index + 1, tracker ? {} : { component: row.component });
        break;
      case "duplicate": {
        const copy = { ...structuredClone(row), id: newId() };
        dispatch({ type: "addRow", sectionId: section.id, index: index + 1, row: copy });
        setEditing({ kind: "row", rowId: copy.id });
        flash(copy.id);
        show("Row duplicated");
        break;
      }
      case "delete":
        setEditing(null);
        dispatch({ type: "deleteRow", rowId });
        show(`Deleted row ${serial.get(rowId) ?? ""}`.trim(), () =>
          dispatch({ type: "addRow", sectionId: section.id, index, row })
        );
        break;
    }
  };

  const deleteSection = (sectionId: string) => {
    const sections = sectionsOf();
    const index = sections.findIndex((s) => s.id === sectionId);
    const section = sections[index];
    if (!section) return;
    const noun = SECTION_NAME[layout].toLowerCase();
    if (section.rows.length > 0 && !window.confirm(`Delete “${section.component}” and its ${section.rows.length} rows?`)) return;
    setEditing(null);
    dispatch({ type: "deleteSection", sectionId });
    show(`Deleted ${noun} “${section.component}”`, () => dispatch({ type: "addSection", index, section }));
  };

  const switchWeek = async (weekOf: string) => {
    if (weekOf === week?.weekOf) return;
    setLoading(true);
    await loadWeek(weekOf);
    setLoading(false);
  };

  const deleteWeek = async () => {
    if (!week) return;
    if (!window.confirm(`Delete the whole sheet for the week of ${formatDay(week.weekOf)}? This can't be undone.`)) return;
    try {
      await api(`/api/pmus/${pmu}/weeks/${week.weekOf}`, "DELETE");
      const rest = (weeks ?? []).filter((w) => w !== week.weekOf);
      setWeeks(rest);
      await loadWeek(rest[0] ?? null);
      show(`Deleted the week of ${formatDay(week.weekOf)}`);
    } catch (err) {
      fail(err);
    }
  };

  const createWeek = async (body: { weekOf: string; copyFrom?: string | null; dropDone?: boolean; sections?: Section[]; replace?: boolean }) => {
    try {
      const { week: created } = await api<{ week: Week }>(`/api/pmus/${pmu}/weeks`, "POST", body);
      setWeeks((list) => [...new Set([created.weekOf, ...(list ?? [])])].sort((a, b) => b.localeCompare(a)));
      setWeek(created);
      setQuery("week", created.weekOf);
      setEditing(null);
      setFilter("all");
      setQueryText("");
      return true;
    } catch (err) {
      fail(err);
      return false;
    }
  };

  const exportExcel = async () => {
    if (!week) return;
    try {
      download(await exportWorkbook(week), exportFileName(week));
    } catch (err) {
      fail(err);
    }
  };

  // Keyboard: N adds a row, / searches.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.ctrlKey || event.metaKey || event.altKey || target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (document.querySelector("dialog[open]")) return;
      if (event.key === "/") {
        event.preventDefault();
        document.getElementById("sheet-search")?.focus();
      } else if (event.key.toLowerCase() === "n" && weekRef.current && !readOnly) {
        event.preventDefault();
        startNewRow();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---------- Render ----------

  const weekIndex = week && weeks ? weeks.indexOf(week.weekOf) : -1;
  const older = weeks && weekIndex >= 0 ? weeks[weekIndex + 1] : undefined;
  const newer = weeks && weekIndex > 0 ? weeks[weekIndex - 1] : undefined;
  const noun = SECTION_NAME[layout];

  const chips: { key: Filter; label: string; count: number; tone: string }[] = stats
    ? [
        { key: "all", label: "All", count: stats.total, tone: "" },
        ...(tracker
          ? PRIORITIES.filter((p) => p !== "Low" || stats.open.Low > 0).map((p) => ({
              key: p as Filter,
              label: p,
              count: stats.open[p],
              tone: `pr-${p}`,
            }))
          : [{ key: "open" as Filter, label: "Open", count: stats.total - stats.done, tone: "" }]),
        ...(tracker ? [{ key: "overdue" as Filter, label: "Overdue", count: stats.overdue, tone: "text-danger" }] : []),
        { key: "done", label: "Done", count: stats.done, tone: "text-good" },
        ...(openComments > 0 ? [{ key: "commented" as Filter, label: "Comments", count: notes.openByRow.size, tone: "bg-warn-soft text-warn" }] : []),
      ]
    : [];

  const editingRow = editing?.kind === "row" ? findRow(week?.sections ?? [], editing.rowId) : null;
  const editingSection = editing?.kind === "section" ? week?.sections.find((s) => s.id === editing.sectionId) : null;

  return (
    <div>
      <div className="print-only mb-2">
        <h1 className="text-center text-lg font-bold">
          {info.name} {tracker ? "Weekly Tracker" : "Priority Activity List"} ({week ? weekTitle(week.weekOf) : ""})
        </h1>
        {tracker && week && <p className="text-center text-xs">Week date: {formatSheetDate(week.weekOf)}</p>}
      </div>

      <header className="no-print mb-4 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex min-w-0 items-center gap-3">
          <PmuBadge pmu={pmu} size="lg" />
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">{info.name}</h1>
            <p className="truncate text-sm text-muted">{tracker ? "Weekly action tracker" : "Priority activity list"}</p>
          </div>
        </div>

        {weeks && weeks.length > 0 && week && (
          <div className="flex items-center gap-1 sm:ml-2">
            <button type="button" className={btn.icon} disabled={!older} onClick={() => older && switchWeek(older)} aria-label="Previous week">
              <ChevronLeft className="h-5 w-5" />
            </button>
            <label className="relative">
              <span className="sr-only">Week</span>
              <select
                className="min-h-10 appearance-none rounded-lg border border-line bg-surface py-1.5 pl-3 pr-8 text-sm font-semibold shadow-sm"
                value={week.weekOf}
                onChange={(event) => switchWeek(event.target.value)}
              >
                {weeks.map((w) => (
                  <option key={w} value={w}>
                    {tracker ? `Week of ${formatDay(w)}` : weekRange(w)}
                  </option>
                ))}
              </select>
              <ChevronRight aria-hidden className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 rotate-90 text-muted" />
            </label>
            <button type="button" className={btn.icon} disabled={!newer} onClick={() => newer && switchWeek(newer)} aria-label="Next week">
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        )}

        {week && (
          <p className="flex items-center gap-1.5 text-xs text-muted" aria-live="polite">
            {saving === "saving" ? (
              <>
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden /> Saving…
              </>
            ) : saving === "error" ? (
              <>
                <CloudOff className="h-3.5 w-3.5 text-danger" aria-hidden /> Not saved
              </>
            ) : (
              <>
                <Cloud className="h-3.5 w-3.5" aria-hidden /> Saved · {week.updatedBy}, {relativeTime(week.updatedAt)}
              </>
            )}
          </p>
        )}

        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {editable ? (
            <Segmented
              label="Edit or view"
              value={access}
              onChange={switchAccess}
              options={[
                { value: "edit", label: <><PencilLine className="h-4 w-4" aria-hidden /> Edit</>, title: "Edit the sheet" },
                { value: "view", label: <><Eye className="h-4 w-4" aria-hidden /> View</>, title: "Read the sheet without changing it. Comments still work." },
              ]}
            />
          ) : (
            <span
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-raised px-3 text-sm font-medium text-muted"
              title="The super admin views PMU sheets and can comment on any row or cell."
            >
              <Eye className="h-4 w-4" aria-hidden /> View only
            </span>
          )}
          {week && (
            <button type="button" className={btn.secondary} onClick={() => window.print()} aria-label="Print">
              <Printer className="h-4 w-4" aria-hidden /> <span className="max-sm:hidden">Print</span>
            </button>
          )}
          {week && !readOnly && (
            <button type="button" className={`${btn.secondary} max-sm:hidden`} onClick={() => setEditing({ kind: "addNote" })}>
              <Sparkles className="h-4 w-4" aria-hidden /> Add from note
            </button>
          )}
          {week && !readOnly && (
            <button type="button" className={`${btn.primary} max-sm:hidden`} onClick={() => startNewRow()}>
              <Plus className="h-4 w-4" aria-hidden /> Add {tracker ? "task" : "activity"}
            </button>
          )}
          <Menu label={<span className="hidden sm:inline">More</span>} icon={<MoreHorizontal className="h-4 w-4" aria-hidden />}>
            {(close) => (
              <>
                {!readOnly && (
                  <>
                    <MenuItem icon={<CalendarPlus />} onClick={() => (close(), setEditing({ kind: "newWeek" }))}>
                      Start a new week
                    </MenuItem>
                    <MenuItem icon={<Sparkles />} disabled={!week} onClick={() => (close(), setEditing({ kind: "addNote" }))}>
                      Add from a note or audio
                    </MenuItem>
                    <MenuItem icon={<FolderPlus />} disabled={!week} onClick={() => (close(), setEditing({ kind: "newSection" }))}>
                      Add {noun.toLowerCase()}
                    </MenuItem>
                    <div className="my-1 h-px bg-line" />
                    <MenuItem icon={<FileUp />} onClick={() => (close(), setEditing({ kind: "import" }))}>
                      Import from Excel
                    </MenuItem>
                  </>
                )}
                <MenuItem icon={<FileDown />} disabled={!week} onClick={() => (close(), void exportExcel())}>
                  Download as Excel
                </MenuItem>
                <MenuItem icon={<Printer />} disabled={!week} onClick={() => (close(), setTimeout(() => window.print(), 50))}>
                  Print / save as PDF
                </MenuItem>
                {!readOnly && (
                  <>
                    <div className="my-1 h-px bg-line" />
                    <MenuItem icon={<Trash2 />} danger disabled={!week} onClick={() => (close(), void deleteWeek())}>
                      Delete this week
                    </MenuItem>
                  </>
                )}
              </>
            )}
          </Menu>
        </div>
      </header>

      {loading && !week ? (
        <div className="space-y-3" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-raised" />
          ))}
        </div>
      ) : !week ? (
        <Empty title={`No sheet for ${info.name} yet`}>
          {readOnly ? (
            <p>
              {editable ? "Switch to Edit to import an Excel file or start a week." : `The ${info.name} team hasn't added a sheet yet.`}
            </p>
          ) : (
          <>
          <p>Bring in last week’s Excel file, or start an empty sheet for this week.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button type="button" className={btn.primary} onClick={() => setEditing({ kind: "import" })}>
              <FileUp className="h-4 w-4" aria-hidden /> Import from Excel
            </button>
            <button type="button" className={btn.secondary} onClick={() => setEditing({ kind: "newWeek" })}>
              <CalendarPlus className="h-4 w-4" aria-hidden /> Start an empty week
            </button>
          </div>
          </>
          )}
        </Empty>
      ) : (
        <>
          <div className="no-print mb-3 flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1 basis-40 sm:basis-64 lg:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
              <input
                id="sheet-search"
                type="search"
                className={`${field} pl-9 pr-9`}
                placeholder={narrow ? "Search…" : `Search ${tracker ? "tasks, officers, status" : "activities, status, next steps"}…`}
                value={query}
                onChange={(event) => setQueryText(event.target.value)}
              />
              {query && (
                <button
                  type="button"
                  className="absolute right-1 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:bg-raised"
                  aria-label="Clear search"
                  onClick={() => setQueryText("")}
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="no-scrollbar -mx-3 flex min-w-0 gap-1.5 overflow-x-auto px-3 max-sm:order-last max-sm:basis-[calc(100%+1.5rem)] sm:mx-0 sm:flex-1 sm:px-0" role="group" aria-label="Filter rows">
            {chips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                aria-pressed={filter === chip.key}
                onClick={() => setFilter(filter === chip.key && chip.key !== "all" ? "all" : chip.key)}
                className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-full border border-line bg-surface px-3 text-sm font-medium text-muted transition-colors hover:text-ink aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent-ink"
              >
                {chip.label}
                <span className={`rounded-full px-1.5 text-xs font-semibold ${chip.tone || "bg-raised text-ink"} ${chip.tone.startsWith("text") ? "bg-raised" : ""}`}>
                  {chip.count}
                </span>
              </button>
            ))}
            </div>
            <Segmented
              label="Layout"
              value={mode}
              onChange={(value) => {
                setView(value);
                localStorage.setItem(viewKey, value);
              }}
              options={[
                { value: "sheet", label: <><SheetIcon className="h-4 w-4" aria-hidden /> <span className="max-sm:sr-only">Sheet</span></>, title: "Spreadsheet view" },
                { value: "cards", label: <><LayoutGrid className="h-4 w-4" aria-hidden /> <span className="max-sm:sr-only">Cards</span></>, title: "Card view, best on phones" },
              ]}
            />
          </div>

          {filtered && (
            <p className="no-print mb-2 text-sm text-muted">
              Showing {visibleCount} of {stats?.total ?? 0} rows.{" "}
              <button type="button" className="font-semibold text-accent-ink underline" onClick={() => (setFilter("all"), setQueryText(""))}>
                Show all
              </button>
            </p>
          )}

          {week.sections.length === 0 ? (
            <Empty title="This sheet is empty">
              {readOnly ? (
                <p>Nothing has been added to this week yet.</p>
              ) : (
                <>
                  <p>Add a {noun.toLowerCase()} to group your rows, then add rows under it.</p>
                  <button type="button" className={`${btn.primary} mt-4`} onClick={() => setEditing({ kind: "newSection" })}>
                    <FolderPlus className="h-4 w-4" aria-hidden /> Add {noun.toLowerCase()}
                  </button>
                </>
              )}
            </Empty>
          ) : visibleCount === 0 && filtered ? (
            <Empty title="Nothing matches">
              <p>Try other words, or clear the filter.</p>
            </Empty>
          ) : (
            <>
              <div className={`screen-sheet ${mode === "sheet" ? "" : "hidden"}`}>
                {narrow && (
                  <div className="no-print mb-2 flex items-center justify-between gap-2 text-xs text-muted">
                    <span>Whole sheet. Tap a row to open it.</span>
                    <span className="inline-flex items-center gap-1" role="group" aria-label="Text size">
                      {[-1, 1].map((step) => {
                        const next = ZOOMS[ZOOMS.indexOf(zoom) + step];
                        return (
                          <button
                            key={step}
                            type="button"
                            disabled={next === undefined}
                            aria-label={step < 0 ? "Smaller text" : "Larger text"}
                            className="inline-flex h-9 min-w-11 items-center justify-center rounded-lg border border-line bg-surface px-2 text-sm font-semibold text-ink disabled:opacity-40"
                            onClick={() => {
                              if (next === undefined) return;
                              setZoom(next);
                              localStorage.setItem(ZOOM_KEY, String(next));
                            }}
                          >
                            {step < 0 ? "A−" : "A+"}
                          </button>
                        );
                      })}
                    </span>
                  </div>
                )}
                <SheetTable
                  zoom={narrow ? zoom : undefined}
                  layout={layout}
                  weekOf={week.weekOf}
                  today={today}
                  sections={visible}
                  serial={serial}
                  filtered={filtered}
                  flashId={flashId}
                  readOnly={readOnly}
                  notes={notes}
                  onOpenRow={(rowId, cell) => setEditing({ kind: "row", rowId, cell })}
                  onEditCell={(rowId, patch) => dispatch({ type: "updateRow", rowId, patch })}
                  onOpenSection={(sectionId) => setEditing({ kind: "section", sectionId })}
                  onAddRow={(sectionId) => startNewRow(sectionId)}
                />
              </div>
              <div className={`screen-cards ${mode === "cards" ? "" : "hidden"}`}>
                <SheetCards
                  layout={layout}
                  weekOf={week.weekOf}
                  today={today}
                  sections={visible}
                  serial={serial}
                  filtered={filtered}
                  flashId={flashId}
                  readOnly={readOnly}
                  notes={notes}
                  onOpenRow={(rowId, cell) => setEditing({ kind: "row", rowId, cell })}
                  onOpenSection={(sectionId) => setEditing({ kind: "section", sectionId })}
                  onAddRow={(sectionId) => startNewRow(sectionId)}
                />
              </div>
            </>
          )}
        </>
      )}

      {week && !readOnly && (
        <button
          type="button"
          onClick={() => setEditing({ kind: "addNote" })}
          aria-label="Add from a note or audio"
          className="no-print fixed bottom-[calc(9rem+env(safe-area-inset-bottom))] right-4 z-20 flex h-11 w-14 items-center justify-center rounded-2xl border border-line bg-surface text-accent-ink shadow-md active:scale-95 sm:hidden"
        >
          <Sparkles className="h-5 w-5" aria-hidden />
        </button>
      )}

      {week && !readOnly && (
        <button
          type="button"
          onClick={() => startNewRow()}
          aria-label={`Add ${tracker ? "task" : "activity"}`}
          className="no-print fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-4 z-20 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-on-accent shadow-lg shadow-accent/30 active:scale-95 sm:hidden"
        >
          <Plus className="h-6 w-6" aria-hidden />
        </button>
      )}

      {week && editingRow && editing?.kind === "row" && readOnly && !editing.edit && (
        <RowViewer
          key={editingRow.row.id}
          row={editingRow.row}
          layout={layout}
          weekOf={week.weekOf}
          sectionName={editingRow.section.component}
          serial={serial.get(editingRow.row.id) ?? null}
          comments={comments.filter((c) => c.rowId === editingRow.row.id)}
          focusCell={editing.cell}
          actions={commentActions}
          onEdit={editable ? () => setEditing({ kind: "row", rowId: editingRow.row.id, edit: true }) : undefined}
          onClose={() => setEditing(null)}
        />
      )}

      {week && editingRow && editing?.kind === "row" && (!readOnly || editing.edit) && (
        <RowEditor
          key={editingRow.row.id}
          row={editingRow.row}
          isNew={false}
          layout={layout}
          sections={week.sections}
          sectionId={editingRow.section.id}
          weekOf={week.weekOf}
          suggestions={suggestions}
          position={{
            serial: serial.get(editingRow.row.id) ?? null,
            first: week.sections[0].rows[0]?.id === editingRow.row.id,
            last: week.sections.at(-1)?.rows.at(-1)?.id === editingRow.row.id,
          }}
          comments={comments.filter((c) => c.rowId === editingRow.row.id)}
          commentActions={commentActions}
          focusCell={editing.cell ?? null}
          onSave={(fields, sectionId) => saveRow(editingRow.row.id, fields, sectionId)}
          onAction={(action) => rowAction(editingRow.row.id, action)}
          onClose={() => setEditing(null)}
        />
      )}

      {week && editing?.kind === "newRow" && (
        <RowEditor
          key={editing.row.id}
          row={editing.row}
          isNew
          layout={layout}
          sections={week.sections}
          sectionId={editing.sectionId}
          weekOf={week.weekOf}
          suggestions={suggestions}
          position={{ serial: null, first: true, last: true }}
          onSave={(fields, sectionId) => {
            const row = { ...fields, id: editing.row.id };
            const target = week.sections.find((s) => s.id === sectionId);
            const index = sectionId === editing.sectionId ? editing.index : (target?.rows.length ?? 0);
            dispatch({ type: "addRow", sectionId, index, row });
            setEditing(null);
            flash(row.id);
          }}
          onAction={() => undefined}
          onClose={() => setEditing(null)}
        />
      )}

      {week && (editing?.kind === "newSection" || editingSection) && (
        <SectionEditor
          key={editingSection?.id ?? "new"}
          section={editingSection ?? { id: newId(), component: "", rows: [] }}
          isNew={!editingSection}
          layout={layout}
          first={week.sections[0]?.id === editingSection?.id}
          last={week.sections.at(-1)?.id === editingSection?.id}
          onSave={(component) => {
            if (editingSection) {
              dispatch({ type: "updateSection", sectionId: editingSection.id, component });
              setEditing(null);
            } else {
              const section = { id: newId(), component, rows: [] };
              dispatch({ type: "addSection", index: week.sections.length, section });
              setEditing({ kind: "newRow", sectionId: section.id, index: 0, row: blankRow() });
            }
          }}
          onMove={(direction) => {
            if (!editingSection) return;
            const index = week.sections.findIndex((s) => s.id === editingSection.id);
            dispatch({ type: "moveSection", sectionId: editingSection.id, index: index + direction });
          }}
          onAddTask={() => editingSection && startNewRow(editingSection.id)}
          onDelete={() => editingSection && deleteSection(editingSection.id)}
          onClose={() => setEditing(null)}
        />
      )}

      {week && editing?.kind === "addNote" && (
        <AddToSheet pmu={pmu} weekOf={week.weekOf} layout={layout} onApply={applyNote} onClose={() => setEditing(null)} />
      )}

      {editing?.kind === "newWeek" && (
        <NewWeekSheet
          latest={weeks?.[0] ?? null}
          current={week}
          existing={weeks ?? []}
          tracker={tracker}
          onCreate={createWeek}
          onClose={() => setEditing(null)}
        />
      )}

      {editing?.kind === "import" && (
        <ImportSheet
          pmu={pmu}
          existing={weeks ?? []}
          fallbackWeek={week?.weekOf ?? null}
          onImport={createWeek}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function NewWeekSheet({
  latest,
  current,
  existing,
  tracker,
  onCreate,
  onClose,
}: {
  latest: string | null;
  current: Week | null;
  existing: string[];
  tracker: boolean;
  onCreate: (body: { weekOf: string; copyFrom?: string | null; dropDone?: boolean }) => Promise<boolean>;
  onClose: () => void;
}) {
  const [weekOf, setWeekOf] = useState(latest ? addDays(latest, 7) : todayISO());
  const [copy, setCopy] = useState(Boolean(current));
  const [dropDone, setDropDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const taken = existing.includes(weekOf);

  return (
    <Sheet
      title="Start a new week"
      subtitle="Each week keeps its own sheet, so earlier weeks stay as they were."
      onClose={onClose}
      footer={
        <div className="flex gap-2">
          <button
            type="button"
            className={`${btn.primary} min-h-11 flex-1 sm:flex-none sm:px-6`}
            disabled={busy || !weekOf || taken}
            onClick={async () => {
              setBusy(true);
              if (!(await onCreate({ weekOf, copyFrom: copy && current ? current.weekOf : null, dropDone }))) setBusy(false);
            }}
          >
            <CalendarPlus className="h-4 w-4" aria-hidden /> {busy ? "Creating…" : "Create week"}
          </button>
          <button type="button" className={`${btn.ghost} min-h-11`} onClick={onClose}>
            Cancel
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        <label className="block">
          <span className={label}>{tracker ? "Week date" : "Week starting"}</span>
          <input type="date" className={`${field} min-h-11`} value={weekOf} onChange={(event) => setWeekOf(event.target.value)} />
          {weekOf && (
            <span className={`mt-1 block text-xs ${taken ? "text-danger" : "text-muted"}`}>
              {taken ? "A sheet for this week already exists." : `${weekRange(weekOf)}${tracker ? " · day counts are worked out from this date" : ""}`}
            </span>
          )}
        </label>
        {current && (
          <div className={`${card} space-y-3 p-4`}>
            <label className="flex items-start gap-3">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-[var(--c-accent)]" checked={copy} onChange={(event) => setCopy(event.target.checked)} />
              <span>
                <span className="block text-sm font-medium">Carry over rows from {tracker ? `the week of ${formatDay(current.weekOf)}` : weekRange(current.weekOf)}</span>
                <span className="block text-xs text-muted">
                  Status and next steps come along for you to update.{tracker ? " Due dates stay the same; day counts become days left." : ""}
                </span>
              </span>
            </label>
            {copy && (
              <label className="flex items-start gap-3">
                <input type="checkbox" className="mt-1 h-4 w-4 accent-[var(--c-accent)]" checked={dropDone} onChange={(event) => setDropDone(event.target.checked)} />
                <span>
                  <span className="block text-sm font-medium">Leave out finished rows</span>
                  <span className="block text-xs text-muted">Rows marked done (green) or with status “Done” / “Completed”.</span>
                </span>
              </label>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}

function ImportSheet({
  pmu,
  existing,
  fallbackWeek,
  onImport,
  onClose,
}: {
  pmu: PmuId;
  existing: string[];
  fallbackWeek: string | null;
  onImport: (body: { weekOf: string; sections: Section[]; replace: boolean }) => Promise<boolean>;
  onClose: () => void;
}) {
  const layout = PMUS[pmu].layout;
  const [result, setResult] = useState<(ImportResult & { fileName: string }) | null>(null);
  const [weekOf, setWeekOf] = useState(fallbackWeek ?? todayISO());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const taken = existing.includes(weekOf);

  const read = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    setResult(null);
    setBusy(true);
    try {
      const parsed = await importWorkbook(await file.arrayBuffer(), layout);
      if (parsed.rowCount === 0) throw new Error("No rows were found under the header.");
      setResult({ ...parsed, fileName: file.name });
      if (parsed.weekOf) setWeekOf(parsed.weekOf);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That file couldn't be read.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      title="Import from Excel"
      subtitle={`Brings a ${PMUS[pmu].name} sheet (.xlsx) in as a week, keeping its groups, colours and bold text.`}
      onClose={onClose}
      footer={
        <div className="flex gap-2">
          <button
            type="button"
            className={`${btn.primary} min-h-11 flex-1 sm:flex-none sm:px-6`}
            disabled={!result || busy || !weekOf}
            onClick={async () => {
              if (!result) return;
              if (taken && !window.confirm(`Replace the existing sheet for ${formatDay(weekOf)} with this file?`)) return;
              setBusy(true);
              if (!(await onImport({ weekOf, sections: result.sections, replace: taken }))) setBusy(false);
            }}
          >
            <FileUp className="h-4 w-4" aria-hidden /> {taken ? "Replace week" : "Import"}
          </button>
          <button type="button" className={`${btn.ghost} min-h-11`} onClick={onClose}>
            Cancel
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        <label className="flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong bg-raised/50 p-5 text-center transition-colors hover:border-accent hover:bg-accent-soft">
          <FileUp className="h-7 w-7 text-muted" aria-hidden />
          <span className="text-sm font-semibold">{result ? result.fileName : "Choose an Excel file"}</span>
          <span className="text-xs text-muted">{busy ? "Reading…" : ".xlsx · the first sheet with a header row is used"}</span>
          <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(event) => read(event.target.files?.[0])} />
        </label>
        {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        {result && (
          <>
            <div className={`${card} p-4`}>
              <p className="text-sm font-semibold">
                Found {result.rowCount} rows in {result.sections.length} {SECTION_NAME[layout].toLowerCase()}
                {result.sections.length === 1 ? "" : "s"}
              </p>
              <ul className="mt-2 max-h-48 space-y-1 overflow-auto text-sm text-muted">
                {result.sections.map((s) => (
                  <li key={s.id} className="flex justify-between gap-3">
                    <span className="truncate">{s.component}</span>
                    <span className="shrink-0 tabular-nums">{s.rows.length}</span>
                  </li>
                ))}
              </ul>
            </div>
            <label className="block">
              <span className={label}>Save as the week of</span>
              <input type="date" className={`${field} min-h-11`} value={weekOf} onChange={(event) => setWeekOf(event.target.value)} />
              <span className={`mt-1 block text-xs ${taken ? "text-warn" : "text-muted"}`}>
                {result.weekOf ? `Date read from the file: ${formatDay(result.weekOf)}. ` : "No date found in the file. "}
                {taken ? "A sheet for this week exists and will be replaced." : weekRange(weekOf)}
              </span>
            </label>
          </>
        )}
      </div>
    </Sheet>
  );
}
