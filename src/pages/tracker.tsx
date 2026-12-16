import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  ClipboardPaste,
  Cloud,
  CloudOff,
  Copy,
  CopyPlus,
  Eraser,
  Eye,
  FileDown,
  FileText,
  FileUp,
  FolderPlus,
  LayoutGrid,
  LoaderCircle,
  Maximize2,
  MessageSquarePlus,
  MoreHorizontal,
  PanelTopClose,
  PanelTopOpen,
  Paperclip,
  PencilLine,
  Plus,
  Presentation,
  Printer,
  Scissors,
  Search,
  Sheet as SheetIcon,
  Sparkles,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { CellPopup } from "@/components/cell-extras";
import { CommentCell, type CommentActions } from "@/components/comments";
import { useCellExtras } from "@/components/use-cell-extras";
import { RowViewer } from "@/components/row-viewer";
import { RowEditor, SectionEditor, type RowAction } from "@/components/editors";
import { usePrinting } from "@/lib/use-printing";
import { CellMenu, type MenuAction } from "@/components/cell-menu";
import { SelectionBar } from "@/components/selection-bar";
import { SlideDeck, type DeckEditing } from "@/components/slide-deck";
import { downloadDeck } from "@/lib/deck-file";
import { slidesOf } from "@/lib/slides";
import { SheetCards, SheetTable, type CellMenuAt } from "@/components/sheet-views";
import { duplicateRowsOps, evenSizes, moveRowsOps, sheetTextSize, shiftRowsOps, textSizeOps, withTextSize, type DropPlace } from "@/lib/rows";
import { useToast } from "@/components/toast";
import { btn, card, Empty, field, label, Menu, MenuItem, PmuBadge, Segmented, Sheet } from "@/components/ui";
import { api } from "@/lib/api";
import { indexComments, type Comment } from "@/lib/comments";
import { download } from "@/lib/download";
import { addDays, daysBetween, mondayOf, relativeTime, todayISO, uploadWeek, weekRange } from "@/lib/dates";
import { exportFileName, exportWorkbook } from "@/lib/excel";
import { exportPdf, pdfFileName } from "@/lib/pdf-export";
import { IMPORT_ACCEPT, importFiles } from "@/lib/import-file";
import type { ImportResult } from "@/lib/import-rows";
import { setQuery, useSearch } from "@/lib/router";
import { matchesWords } from "@/lib/search";
import { isResponsible, officersOf, UNASSIGNED } from "@/lib/officers";
import { setPriority, usePriorityRows } from "@/lib/priority-data";
import {
  applyOp,
  BASE_SIZE,
  blankRow,
  findRow,
  invertOps,
  isDone,
  LAYOUT_COLUMNS,
  newId,
  SECTION_NAME,
  serials,
  weekStats,
  type CellFormat,
  type CellFormats,
  type FillCell,
  type Highlight,
  type Op,
  type Row,
  type RowFields,
  type Section,
  type Week,
  groupTones,
  textCells,
} from "@/lib/sheet";
import { canEdit, isOwnLogin, PMUS, type PmuId, type User } from "@/lib/users";
import { SheetToolbar } from "@/components/sheet-toolbar";
import { AddToSheet } from "@/components/add-to-sheet";
import type { DraftRow, RowUpdate } from "@/lib/ai-rows";

type Filter = "all" | "today" | "open" | "done" | "commented";

type ViewMode = "sheet" | "cards" | "slides";

const VIEW_KEY = "view-mode";
const PHONE_VIEW_KEY = "view-mode-phone";
const SLIDES_VIEW_KEY = "layout-view";
const SLIDES_PHONE_VIEW_KEY = "layout-view-phone";
const CONTROLS_KEY = "sheet-controls";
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

const matches = (row: Row, query: string) => matchesWords([row.component, row.task, row.responsibility, row.status, row.nextSteps].join("\n"), query);

function useToday() {
  const [today, setToday] = useState(todayISO);
  useEffect(() => {
    const timer = setInterval(() => setToday(todayISO()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return today;
}

/** A change made on this screen: the edits themselves, and the ones that take them back. */
interface Step {
  weekOf: string;
  undo: Op[];
  redo: Op[];
}

/** The most edits the server takes in one save. */
const OPS_PER_SAVE = 200;

export function TrackerPage({
  pmu,
  user,
  tabs,
  hidden = false,
}: {
  pmu: PmuId;
  user: User;
  /** A PMU's page switcher, which shares a row with the button that puts the controls away. */
  tabs?: ReactNode;
  /** Another page is showing; the sheet stays mounted behind it. */
  hidden?: boolean;
}) {
  const info = PMUS[pmu];
  const editable = canEdit(user, pmu);
  const layout = info.layout;
  const tracker = layout === "tracker";
  const cellKeys = useMemo(() => textCells(layout), [layout]);
  const { show, fail } = useToast();
  const today = useToday();

  const [weeks, setWeeks] = useState<string[] | null>(null);
  const [week, setWeek] = useState<Week | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<"idle" | "saving" | "error">("idle");
  const [editing, setEditing] = useState<Editing>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [spotlight, setSpotlight] = useState(false);
  const flashTimer = useRef(0);
  const [query, setQueryText] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  /** The officer or team the sheet is narrowed to; "" for everyone. */
  const [officer, setOfficer] = useState("");
  const [narrow, setNarrow] = useState(() => window.matchMedia("(max-width: 767px)").matches);
  // Phones remember their own choice, and start on the whole sheet fitted to the screen.
  // Slides are the super admin's view; a team sees its own under "How admin sees it".
  const canSlides = !user.pmu;
  const viewKeyFor = (phone: boolean) => (canSlides ? (phone ? SLIDES_PHONE_VIEW_KEY : SLIDES_VIEW_KEY) : phone ? PHONE_VIEW_KEY : VIEW_KEY);
  const viewKey = viewKeyFor(narrow);
  const [view, setView] = useState<ViewMode | null>(() => {
    const saved = localStorage.getItem(viewKeyFor(window.matchMedia("(max-width: 767px)").matches));
    return saved === "sheet" || saved === "cards" || saved === "slides" ? saved : null;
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
  // Private cell comments are the PMU login's own; documents are changed only while it is editing.
  const extras = useCellExtras(pmu, week?.weekOf ?? null, { canNote: isOwnLogin(user, pmu), canUpload: !readOnly });

  const weekRef = useRef(week);
  weekRef.current = week;
  const { rowIds: priorities, adminRowIds: adminPriorities, setRowIds: setPriorities, refresh: refreshPriorities } = usePriorityRows(pmu);
  const queue = useRef<{ weekOf: string; ops: Op[] }[]>([]);
  /** Edits made on this screen, for Undo and Redo. */
  const history = useRef<{ undo: Step[]; redo: Step[] }>({ undo: [], redo: [] });
  const [, setHistoryAt] = useState(0);
  /** Cells picked for the toolbar, as "rowId:cell". */
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  /** Whole rows picked by their checkboxes; the row a Shift + click counts from; and the right-click menu. */
  const [rowSel, setRowSel] = useState<ReadonlySet<string>>(new Set());
  const rowAnchor = useRef<string | null>(null);
  const [menu, setMenu] = useState<CellMenuAt | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const clearSelection = useCallback(() => {
    setSelected((now) => (now.size ? new Set() : now));
    setRowSel((now) => (now.size ? new Set() : now));
    setMenu(null);
  }, []);
  const clearCells = useCallback(() => setSelected((now) => (now.size ? new Set() : now)), []);
  // A click anywhere else lets the picked cells and rows go.
  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      if (!(event.target as Element).closest?.(".sheet-table tbody td.cell, [role=toolbar], [role=menu], [data-keeps-selection], dialog")) clearSelection();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [clearSelection]);
  const sending = useRef(false);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const onChange = () => setNarrow(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  const mode: ViewMode = view === "slides" && !canSlides ? "sheet" : (view ?? (canSlides ? "slides" : "sheet"));
  // On a computer, everything above the sheet (week and actions, search and filters, formatting) can be put away.
  const [controlsOn, setControlsOn] = useState(() => localStorage.getItem(CONTROLS_KEY) !== "hidden");
  const tucked = !narrow && week !== null && !controlsOn;
  const toolbarShown = !readOnly && !narrow && mode !== "cards" && controlsOn;
  const toggleControls = () => {
    setControlsOn(!controlsOn);
    localStorage.setItem(CONTROLS_KEY, controlsOn ? "hidden" : "shown");
  };

  /** `jumped`: the row was asked for from elsewhere, so its highlight stays up long enough to find it. */
  const flash = (id: string, jumped = false) => {
    window.clearTimeout(flashTimer.current);
    setFlashId(id);
    setSpotlight(jumped);
    flashTimer.current = window.setTimeout(() => setFlashId(null), jumped ? 4000 : 1700);
  };

  const showAll = () => {
    setFilter("all");
    setQueryText("");
    setOfficer("");
  };

  // Arriving from a search result, a notification, the admin's lists or "How admin sees it": show which row was meant.
  const search = useSearch();
  useEffect(() => {
    const params = new URLSearchParams(search);
    const wanted = params.get("row");
    if (!wanted || !week) return;
    // A notification can ask for the latest week while an older one is open.
    const asked = params.get("week");
    if (asked && asked !== week.weekOf && weeks?.includes(asked)) {
      void loadWeek(asked);
      return;
    }
    setQuery("row", null);
    showAll();
    setTimeout(() => flash(wanted, true), 400);
    // The row may have been asked for because of a comment newer than the ones already loaded.
    api<{ comments: Comment[] }>(`/api/pmus/${pmu}/weeks/${week.weekOf}/comments`)
      .then(({ comments: notes }) => setComments(notes))
      .catch(fail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, week]);

  // ---------- Loading ----------

  /** The newest week's date, which the address leaves out so that a reload or bookmark opens whatever is newest. */
  const newestRef = useRef<string | null>(null);
  const addressWeek = useCallback((weekOf: string) => setQuery("week", weekOf === newestRef.current ? null : weekOf), []);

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
        addressWeek(loaded.weekOf);
      } catch (err) {
        fail(err);
      }
    },
    [pmu, fail, addressWeek]
  );

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { weeks: list } = await api<{ weeks: string[] }>(`/api/pmus/${pmu}/weeks`);
        if (!live) return;
        setWeeks(list);
        newestRef.current = list[0] ?? null;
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
        newestRef.current = list[0] ?? null;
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
    // The server takes a limited number of changes at once; the rest go in the next save.
    while (queue.current.length && queue.current[0].weekOf === weekOf && batch.length + queue.current[0].ops.length <= OPS_PER_SAVE) {
      batch.push(...queue.current.shift()!.ops);
    }
    sending.current = true;
    setSaving("saving");
    try {
      const { week: saved } = await api<{ week: Week }>(`/api/pmus/${pmu}/weeks/${weekOf}`, "PATCH", { ops: batch });
      sending.current = false;
      if (queue.current.length === 0) {
        if (weekRef.current?.weekOf === saved.weekOf) setWeek(saved);
        setSaving("idle");
        // A task just marked done has lost its priority.
        void refreshPriorities();
      } else {
        void flush();
      }
    } catch (err) {
      sending.current = false;
      queue.current = [];
      history.current = { undo: [], redo: [] };
      setSaving("error");
      fail(err);
      void loadWeek(weekOf);
    }
  }, [pmu, fail, loadWeek, refreshPriorities]);

  /** Shows the changes at once and queues them for saving. */
  const send = useCallback(
    (ops: Op[]) => {
      const current = weekRef.current;
      if (!current || ops.length === 0) return;
      const sections = ops.reduce(applyOp, current.sections);
      // Kept up to date at once, so a second change made before the screen redraws builds on this one.
      weekRef.current = { ...current, sections };
      setWeek((w) => (w ? { ...w, sections: ops.reduce(applyOp, w.sections) } : w));
      for (let i = 0; i < ops.length; i += OPS_PER_SAVE) queue.current.push({ weekOf: current.weekOf, ops: ops.slice(i, i + OPS_PER_SAVE) });
      void flush();
    },
    [flush]
  );

  const dispatch = useCallback(
    (...ops: Op[]) => {
      const current = weekRef.current;
      if (!current || ops.length === 0) return;
      // A new row takes the sheet's text size, so no row differs from the rest.
      const size = sheetTextSize(current.sections, cellKeys);
      if (size !== BASE_SIZE) ops = ops.map((op) => (op.type === "addRow" ? { ...op, row: withTextSize(op.row, cellKeys, size) } : op));
      history.current.undo = [...history.current.undo.slice(-99), { weekOf: current.weekOf, undo: invertOps(current.sections, ops), redo: ops }];
      history.current.redo = [];
      setHistoryAt((n) => n + 1);
      send(ops);
    },
    [send, cellKeys]
  );

  /** Takes back the last change made here on the open week, or puts it back again. */
  const travel = (direction: "undo" | "redo") => {
    const from = history.current[direction];
    const step = from.at(-1);
    if (!step || step.weekOf !== weekRef.current?.weekOf) return;
    from.pop();
    history.current[direction === "undo" ? "redo" : "undo"].push(step);
    setHistoryAt((n) => n + 1);
    send(step[direction]);
  };
  const canTravel = (direction: "undo" | "redo") => Boolean(week) && history.current[direction].at(-1)?.weekOf === week?.weekOf;

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (sending.current || queue.current.length) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  // ---------- Comments ----------

  const commentActions: CommentActions = {
    canWrite: !user.pmu,
    onSave: async (rowId, body) => {
      const weekOf = weekRef.current?.weekOf;
      if (!weekOf) return false;
      try {
        const { comments: saved } = await api<{ comments: Comment[] }>(`/api/pmus/${pmu}/weeks/${weekOf}/comments/${rowId}`, "PUT", { body });
        if (weekRef.current?.weekOf === weekOf) setComments((list) => [...list.filter((c) => c.rowId !== rowId), ...saved]);
        show(body ? "Comment saved" : "Comment deleted");
        return true;
      } catch (err) {
        fail(err);
        return false;
      }
    },
    onResolve: async (ids, resolved) => {
      try {
        const { comments: saved } = await api<{ comments: Comment[] }>(`/api/pmus/${pmu}/comments`, "PATCH", { ids, resolved });
        const byId = new Map(saved.map((c) => [c.id, c]));
        setComments((list) => list.map((c) => byId.get(c.id) ?? c));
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
  // The super admin's comments have a column on the right of the sheet. It is left off paper, where the sheet
  // keeps its own columns.
  const printing = usePrinting();
  const commentBox = (rowId: string, compact: boolean) => {
    const rowComments = comments.filter((c) => c.rowId === rowId);
    // A PMU only reads, so a row without a comment has nothing to show.
    if (user.pmu && rowComments.length === 0) return null;
    return (
      <CommentCell
        // Its own box for each week, so text being typed never moves to another week's row.
        key={`${week?.weekOf}:${rowId}`}
        rowId={rowId}
        comments={rowComments}
        actions={commentActions}
        compact={compact}
        serial={serial.get(rowId) ?? null}
        onOpenRow={() => setEditing({ kind: "row", rowId })}
      />
    );
  };
  const commentColumn = printing ? undefined : commentBox;

  const switchAccess = (value: "edit" | "view") => {
    clearSelection();
    setAccess(value);
    localStorage.setItem(accessKey(pmu), value);
    setEditing(null);
  };

  // ---------- Derived ----------

  const stats = useMemo(() => (week ? weekStats(week) : null), [week]);
  const suggestions = useMemo(() => {
    const rows = week?.sections.flatMap((s) => s.rows) ?? [];
    const unique = (values: string[]) => [...new Set(values.map((v) => v.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    return {
      people: unique(rows.map((r) => r.responsibility)),
      components: unique(rows.map((r) => r.component)),
    };
  }, [week]);

  // Priorities only mean something on the latest week. Everyone who opens the sheet can star tasks.
  const latest = week !== null && weeks?.[0] === week.weekOf;
  const marked = useMemo(() => new Set(latest ? priorities : []), [latest, priorities]);
  // Only the Khelo India login filters by officer or team.
  const canPickOfficer = user.pmu === "khelo-india";
  const officers = useMemo(() => (canPickOfficer ? officersOf(week?.sections.flatMap((s) => s.rows) ?? []) : []), [canPickOfficer, week]);
  const unassigned = canPickOfficer ? (week?.sections.flatMap((s) => s.rows).filter((row) => isResponsible(row, UNASSIGNED)).length ?? 0) : 0;
  const officerName = officer === UNASSIGNED ? "Not assigned" : officers.find((o) => o.key === officer)?.name;
  // A week that doesn't name the chosen person shows everyone.
  useEffect(() => {
    if (officer && week && !officerName) setOfficer("");
  }, [officer, week, officerName]);
  // The filter chips count the chosen officer's rows.
  const counted = (week?.sections.flatMap((s) => s.rows) ?? []).filter((row) => !officer || isResponsible(row, officer));
  const doneCount = counted.filter(isDone).length;
  const commentedCount = counted.filter((row) => notes.rows.has(row.id)).length;
  const openCommented = counted.filter((row) => notes.openByRow.has(row.id)).length;
  const todayCount = counted.filter((row) => marked.has(row.id) && !isDone(row)).length;
  const toggleStar = (rowId: string) => {
    const on = !marked.has(rowId);
    setPriorities((list) => (on ? [...list, rowId] : list.filter((id) => id !== rowId)));
    setPriority(pmu, rowId, on)
      .catch(fail)
      .finally(() => void refreshPriorities());
  };
  // An older week has no Priorities filter, so it falls back to showing everything.
  useEffect(() => {
    if (filter === "today" && week && !latest) setFilter("all");
  }, [filter, week, latest]);

  const filtered = query.trim() !== "" || filter !== "all" || officer !== "";
  const shown = useMemo(() => evenSizes(week?.sections ?? [], cellKeys), [week, cellKeys]);
  const visible = useMemo(() => {
    if (!filtered) return shown;
    const keep = (row: Row) => {
      if (!matches(row, query.trim())) return false;
      if (officer && !isResponsible(row, officer)) return false;
      switch (filter) {
        case "all":
          return true;
        case "today":
          return marked.has(row.id) && !isDone(row);
        case "open":
          return !isDone(row);
        case "done":
          return isDone(row);
        case "commented":
          return notes.rows.has(row.id);
      }
    };
    return shown.map((s) => ({ ...s, rows: s.rows.filter(keep) })).filter((s) => s.rows.length > 0);
  }, [shown, query, filter, officer, filtered, notes, marked]);
  // Numbered as shown, so a filtered sheet still counts 1, 2, 3.
  const serial = useMemo(() => serials(visible), [visible]);
  // A PMU sees the super admin's stars but can't take them off.
  const locked = useMemo(() => new Set(user.pmu ? adminPriorities : []), [user.pmu, adminPriorities]);
  const star = latest ? { marked, locked, toggle: toggleStar } : undefined;
  // Taken from the whole sheet, so a group keeps its colour while the rows are filtered.
  const tones = useMemo(() => groupTones(week?.sections ?? []), [week]);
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
      const row = blankRow({
        component: draft.component,
        task: draft.task,
        responsibility: tracker ? draft.responsibility : "",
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
      if (tracker && update.responsibility && update.responsibility !== row.responsibility) patch.responsibility = update.responsibility;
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
    showAll();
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
        startNewRow(section.id, index + 1, { component: row.component });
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

  // ---------- Toolbar ----------

  // Another week has its own rows, even where they were carried over under the same names.
  const openWeek = week?.weekOf;
  useEffect(() => clearSelection(), [openWeek, clearSelection]);

  const selectCell = (rowId: string, cell: FillCell, add: boolean) => {
    const key = `${rowId}:${cell}`;
    setRowSel(new Set());
    setSelected((now) => {
      if (!add) return new Set([key]);
      const next = new Set(now);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  };
  const selectAll = () => {
    setRowSel(new Set());
    setSelected(new Set(visible.flatMap((s) => s.rows.flatMap((row) => cellKeys.map((cell) => `${row.id}:${cell}`)))));
  };

  const shownIds = visible.flatMap((s) => s.rows.map((row) => row.id));
  // A row a filter has hidden is not acted on.
  const selectedRows = new Set(shownIds.filter((id) => rowSel.has(id)));
  const selectRow = (rowId: string, how: "one" | "toggle" | "range") => {
    setSelected(new Set());
    const from = how === "range" && rowAnchor.current ? shownIds.indexOf(rowAnchor.current) : -1;
    if (from === -1) rowAnchor.current = rowId;
    const to = shownIds.indexOf(rowId);
    setRowSel((now) => {
      if (from !== -1) return new Set(shownIds.slice(Math.min(from, to), Math.max(from, to) + 1));
      if (how === "toggle") {
        const next = new Set(now);
        if (!next.delete(rowId)) next.add(rowId);
        return next;
      }
      return now.size === 1 && now.has(rowId) ? new Set() : new Set([rowId]);
    });
  };

  const selectAllRows = (on: boolean) => {
    setSelected(new Set());
    setRowSel(new Set(on ? shownIds : []));
  };

  /** The picked cells that are still on the sheet; every cell of a picked row. */
  const pickedKeys = selectedRows.size ? [...selectedRows].flatMap((rowId) => cellKeys.map((cell) => `${rowId}:${cell}`)) : [...selected];
  const picked = pickedKeys.flatMap((key) => {
    const [rowId, cell] = key.split(":") as [string, FillCell];
    const found = findRow(week?.sections ?? [], rowId);
    return found ? [{ row: found.row, cell }] : [];
  });
  const pickedRows = [...new Set(picked.map((p) => p.row.id))];
  const pickedDone = pickedRows.length > 0 && picked.every((p) => p.row.highlight === "green");

  /** One change for each row that has picked cells. */
  const changePicked = (change: (row: Row, cells: FillCell[]) => Partial<RowFields>) => {
    const sections = sectionsOf();
    dispatch(
      ...pickedRows.flatMap((rowId): Op[] => {
        const row = findRow(sections, rowId)?.row;
        if (!row) return [];
        const cells = picked.filter((p) => p.row.id === rowId).map((p) => p.cell);
        return [{ type: "updateRow", rowId, patch: change(row, cells) }];
      })
    );
  };
  const formatPicked = (change: (format: CellFormat) => CellFormat) =>
    changePicked((row, cells) => {
      const formats: CellFormats = { ...row.formats };
      for (const cell of cells) {
        const old = formats[cell] ?? {};
        // The text size belongs to the whole sheet, so formatting one cell never changes it.
        const next = Object.fromEntries(Object.entries({ ...change(old), size: old.size }).filter(([, value]) => value !== undefined && value !== false));
        if (Object.keys(next).length) formats[cell] = next;
        else delete formats[cell];
      }
      return { formats };
    });
  const textSize = sheetTextSize(week?.sections ?? [], cellKeys);
  const setTextSize = (size: number) => dispatch(...textSizeOps(sectionsOf(), cellKeys, size));
  const fillPicked = (fill: Highlight) => changePicked((row, cells) => ({ fills: { ...row.fills, ...Object.fromEntries(cells.map((cell) => [cell, fill])) } }));

  const rowTools = {
    addBelow: () => {
      const rowId = pickedRows.at(-1);
      if (rowId) rowAction(rowId, "insertBelow");
    },
    toggleDone: () => {
      const rows = pickedRows.flatMap((id) => findRow(sectionsOf(), id)?.row ?? []);
      const done = rows.every((row) => row.highlight === "green");
      dispatch(...rows.map((row): Op => ({ type: "updateRow", rowId: row.id, patch: { highlight: done ? "none" : "green" } })));
    },
    remove: () => {
      if (pickedRows.length === 0) return;
      if (pickedRows.length > 1 && !window.confirm(`Delete ${pickedRows.length} rows?`)) return;
      const ops = pickedRows.map((rowId): Op => ({ type: "deleteRow", rowId }));
      const back = invertOps(sectionsOf(), ops);
      dispatch(...ops);
      clearSelection();
      show(ops.length === 1 ? "Row deleted" : `${ops.length} rows deleted`, () => dispatch(...back));
    },
  };

  const moveRows = (ids: ReadonlySet<string>, place: DropPlace) => dispatch(...moveRowsOps(sectionsOf(), ids, place));
  const shiftPicked = (step: -1 | 1) => dispatch(...shiftRowsOps(sectionsOf(), new Set(pickedRows), step));
  const duplicatePicked = () => dispatch(...duplicateRowsOps(sectionsOf(), new Set(pickedRows)));
  const moveToGroup = (sectionId: string) => {
    const last = sectionsOf().find((s) => s.id === sectionId)?.rows.at(-1);
    moveRows(new Set(pickedRows), { sectionId, rowId: last?.id, after: true });
  };

  // ---------- Slides ----------

  /** Puts a new row on the sheet from the slides, with any filter lifted so that it shows. */
  const addSlideRow = (op: Extract<Op, { type: "addRow" }>) => {
    dispatch(op);
    if (filtered) showAll();
    return op.row.id;
  };
  const deckEditing: DeckEditing = {
    onPick: (rowId, cell) => selectCell(rowId, cell, false),
    onEditCell: (rowId, patch) => dispatch({ type: "updateRow", rowId, patch }),
    onRename: (sectionId, component) => dispatch({ type: "updateSection", sectionId, component }),
    onAdd: (after) => {
      const found = after ? findRow(sectionsOf(), after.row.id) : null;
      const section = found?.section ?? sectionsOf()[0];
      if (!section) return null;
      const row = blankRow({ component: found?.row.component ?? "" });
      return addSlideRow({ type: "addRow", sectionId: section.id, index: found ? found.index + 1 : section.rows.length, row });
    },
    onDuplicate: (rowId) => {
      const [op] = duplicateRowsOps(sectionsOf(), new Set([rowId]));
      return op?.type === "addRow" ? addSlideRow(op) : null;
    },
    onDelete: (rowId) => rowAction(rowId, "delete"),
    onShift: (rowId, step) => {
      const ops = shiftRowsOps(sectionsOf(), new Set([rowId]), step);
      dispatch(...ops);
      const moved = ops[0];
      if (moved?.type !== "moveRow") return;
      const group = sectionsOf().find((s) => s.id === moved.sectionId);
      if (group) show(`Slide moved ${step < 0 ? "up" : "down"}: now ${moved.index + 1} of ${group.rows.length} in “${group.component.replace(/\*\*/g, "")}”`);
    },
    onToggleDone: (rowId) => {
      const row = findRow(sectionsOf(), rowId)?.row;
      if (row) dispatch({ type: "updateRow", rowId, patch: { highlight: row.highlight === "green" ? "none" : "green" } });
    },
    onMove: (rowIds, place) => moveRows(rowIds, place),
  };

  // ---------- Clipboard and the right-click menu ----------

  /** The picked cells as a spreadsheet would copy them: tabs between cells, a line for each row. */
  const pickedText = () => pickedRows.map((id) => picked.filter((p) => p.row.id === id).map((p) => p.row[p.cell]).join("\t")).join("\n");
  const copyPicked = async () => {
    try {
      await navigator.clipboard.writeText(pickedText());
      return true;
    } catch {
      fail(new Error("The browser didn't allow copying. Click the cell and press Ctrl + C."));
      return false;
    }
  };
  const writePicked = (text: string) => changePicked((_row, cells) => Object.fromEntries(cells.map((cell) => [cell, text])));
  const cutPicked = async () => {
    if (await copyPicked()) writePicked("");
  };
  const pastePicked = async () => {
    try {
      writePicked((await navigator.clipboard.readText()).replace(/\s+$/, ""));
    } catch {
      fail(new Error("The browser didn't allow pasting. Click the cell and press Ctrl + V."));
    }
  };

  const openCellMenu = (at: CellMenuAt) => {
    // A right-click outside what is picked picks what was clicked.
    if (!selectedRows.has(at.rowId)) {
      if (!at.cell) selectRow(at.rowId, "one");
      else if (selectedRows.size > 0 || !selected.has(`${at.rowId}:${at.cell}`)) selectCell(at.rowId, at.cell, false);
    }
    setMenu(at);
  };

  const menuActions = ({ rowId, cell, anchor }: CellMenuAt): MenuAction[][] => {
    const found = findRow(week?.sections ?? [], rowId);
    if (!found) return [];
    const one = pickedRows.length === 1;
    const rows = pickedRows.length === 1 ? "row" : "rows";
    const insert = (offset: 0 | 1) => startNewRow(found.section.id, found.index + offset, { component: found.row.component });
    const starable = latest ? pickedRows.filter((id) => !locked.has(id) && !isDone(findRow(week?.sections ?? [], id)!.row)) : [];
    const allStarred = starable.every((id) => marked.has(id));
    return [
      [
        { label: "Cut", icon: Scissors, onClick: () => void cutPicked() },
        { label: "Copy", icon: Copy, onClick: () => void copyPicked() },
        { label: "Paste", icon: ClipboardPaste, onClick: () => void pastePicked() },
        { label: "Clear contents", icon: Eraser, onClick: () => writePicked("") },
      ],
      [
        { label: "Insert row above", icon: ArrowUpToLine, disabled: !one, onClick: () => insert(0) },
        { label: "Insert row below", icon: ArrowDownToLine, disabled: !one, onClick: () => insert(1) },
        { label: `Duplicate ${rows}`, icon: CopyPlus, onClick: duplicatePicked },
        { label: `Delete ${rows}`, icon: Trash2, danger: true, onClick: rowTools.remove },
      ],
      [
        { label: "Move up", icon: ArrowUp, onClick: () => shiftPicked(-1) },
        { label: "Move down", icon: ArrowDown, onClick: () => shiftPicked(1) },
        { label: pickedDone ? "Mark not done" : "Mark done", icon: CircleCheck, onClick: rowTools.toggleDone },
        ...(starable.length
          ? [{ label: allStarred ? "Remove from priorities" : "Add to today's priorities", icon: Star, onClick: () => starable.filter((id) => marked.has(id) === allStarred).forEach(toggleStar) }]
          : []),
      ],
      [
        ...(one && cell && extras.canNote ? [{ label: "Comment on this cell", icon: MessageSquarePlus, onClick: () => extras.open(rowId, cell, "note", anchor) }] : []),
        ...(one && cell && extras.canUpload ? [{ label: "Documents on this cell", icon: Paperclip, onClick: () => extras.open(rowId, cell, "documents", anchor) }] : []),
        { label: "Open the whole row", icon: Maximize2, disabled: !one, onClick: () => setEditing({ kind: "row", rowId, cell }) },
      ],
    ];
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
    if (!window.confirm(`Delete the whole sheet for ${weekRange(week.weekOf)}, with its comments and documents? This can't be undone.`)) return;
    try {
      await api(`/api/pmus/${pmu}/weeks/${week.weekOf}`, "DELETE");
      const rest = (weeks ?? []).filter((w) => w !== week.weekOf);
      setWeeks(rest);
      newestRef.current = rest[0] ?? null;
      await loadWeek(rest[0] ?? null);
      show(`Deleted the week of ${weekRange(week.weekOf)}`);
    } catch (err) {
      fail(err);
    }
  };

  const createWeek = async (body: { weekOf: string; copyFrom?: string | null; dropDone?: boolean; sections?: Section[]; replace?: boolean }) => {
    try {
      const { week: created } = await api<{ week: Week }>(`/api/pmus/${pmu}/weeks`, "POST", body);
      setWeeks((list) => [...new Set([created.weekOf, ...(list ?? [])])].sort((a, b) => b.localeCompare(a)));
      setWeek(created);
      if (!newestRef.current || created.weekOf > newestRef.current) newestRef.current = created.weekOf;
      addressWeek(created.weekOf);
      setEditing(null);
      showAll();
      return true;
    } catch (err) {
      fail(err);
      return false;
    }
  };

  const exportExcel = async () => {
    if (!week) return;
    try {
      download(await exportWorkbook({ ...week, sections: shown }), exportFileName(week));
    } catch (err) {
      fail(err);
    }
  };

  const exportPdfFile = async () => {
    if (!week) return;
    try {
      download(await exportPdf({ ...week, sections: shown }, officerName), pdfFileName(week));
    } catch (err) {
      fail(err);
    }
  };

  const exportSlides = async () => {
    if (!week) return;
    try {
      const range = weekRange(week.weekOf);
      await downloadDeck(slidesOf(visible, tones), {
        priorities: marked,
        comments,
        documents: (rowId, cell) => extras.documentsAt(rowId, cell).map((d) => d.name),
        footer: `${info.name} · ${range}`,
        layout,
        fileName: `Priority Activity List - ${info.name} - ${range}`,
      });
    } catch (err) {
      fail(err);
    }
  };

  // Keyboard: N adds a row, / searches.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      // A ticked checkbox keeps the focus, but Esc and Undo must still work then.
      const typing = target.isContentEditable || (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) && (target as HTMLInputElement).type !== "checkbox");
      const key = event.key.toLowerCase();
      if (event.key === "Escape" && !typing && !document.querySelector("dialog[open]")) clearSelection();
      if ((event.ctrlKey || event.metaKey) && (key === "z" || key === "y") && !typing && !readOnly && !document.querySelector("dialog[open]")) {
        event.preventDefault();
        travel(key === "y" || event.shiftKey ? "redo" : "undo");
        return;
      }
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
        { key: "all", label: "All", count: counted.length, tone: "" },
        ...(latest ? [{ key: "today" as Filter, label: "Priorities", count: todayCount, tone: "" }] : []),
        { key: "open", label: "Open", count: counted.length - doneCount, tone: "" },
        { key: "done", label: "Done", count: doneCount, tone: "text-good" },
        // There only when the sheet has comments, or while it is on. Orange while any of them is open.
        ...(commentedCount > 0 || filter === "commented"
          ? [{ key: "commented" as Filter, label: "Comments", count: commentedCount, tone: openCommented > 0 ? "bg-warn-soft text-warn" : "text-good" }]
          : []),
      ]
    : [];

  const editingRow = editing?.kind === "row" ? findRow(week?.sections ?? [], editing.rowId) : null;
  const editingSection = editing?.kind === "section" ? week?.sections.find((s) => s.id === editing.sectionId) : null;

  const ControlsIcon = controlsOn ? PanelTopClose : PanelTopOpen;
  const controlsLabel = controlsOn ? "Hide controls" : "Show controls";
  // Beside a PMU's page tabs the button is spelt out. The super admin has no tabs, so there it is an icon that ends
  // the header's buttons, rather than taking a row of its own.
  const controlsToggle =
    !hidden && !narrow && week !== null ? (
      tabs ? (
        <div className="ml-auto inline-flex rounded-xl border border-line bg-raised p-1">
          <button
            type="button"
            onClick={toggleControls}
            className="inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-sm font-medium text-muted transition-colors hover:bg-surface hover:text-ink"
          >
            <ControlsIcon className="h-4 w-4" aria-hidden /> {controlsLabel}
          </button>
        </div>
      ) : (
        <button type="button" className={`${btn.secondary} px-2.5 ${tucked ? "ml-auto" : ""}`} title={controlsLabel} aria-label={controlsLabel} onClick={toggleControls}>
          <ControlsIcon className="h-4 w-4" aria-hidden />
        </button>
      )
    ) : null;
  const toggleInHeader = !tabs && !tucked;
  const saveState = week && (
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
  );

  return (
    <>
    {(tabs || tucked) && (
      <div className="no-print mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        {tabs}
        {/* With the controls put away, this still says which sheet is open and whether it is saved. */}
        {!hidden && tucked && (
          <>
            <p className="min-w-0 break-words text-sm text-muted">
              <span className="font-semibold text-ink">{info.name}</span> · {weekRange(week.weekOf)}
            </p>
            {saveState}
          </>
        )}
        {!toggleInHeader && controlsToggle}
      </div>
    )}
    <div hidden={hidden} data-print={mode === "slides" ? "slides" : undefined}>
      <div className="print-only mb-2">
        <h1 className="text-center text-lg font-bold">
          {info.name} Priority Activity List ({week ? weekRange(week.weekOf) : ""}){officerName ? ` - ${officerName}` : ""}
        </h1>
      </div>

      <header className={`no-print mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 ${tucked ? "hidden" : ""}`}>
        <div className="flex min-w-0 items-center gap-3">
          <PmuBadge pmu={pmu} size="lg" />
          <div className="min-w-0">
            <h1 className="break-words text-xl font-semibold tracking-tight sm:text-2xl">{info.name}</h1>
            <p className="text-sm text-muted">Priority activity list</p>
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
                    {weekRange(w)}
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

        {saveState}

        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {editable ? (
            <Segmented
              label="Edit or view"
              value={access}
              onChange={switchAccess}
              options={[
                { value: "edit", label: <><PencilLine className="h-4 w-4" aria-hidden /> Edit</>, title: "Edit the sheet" },
                { value: "view", label: <><Eye className="h-4 w-4" aria-hidden /> View</>, title: "Read the sheet without changing it. Your own cell comments still work." },
              ]}
            />
          ) : (
            <span
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-raised px-3 text-sm font-medium text-muted"
              title="This login can read this sheet but not change it."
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
                      Import a file
                    </MenuItem>
                  </>
                )}
                <MenuItem icon={<FileDown />} disabled={!week} onClick={() => (close(), void exportExcel())}>
                  Download as Excel
                </MenuItem>
                <MenuItem icon={<Presentation />} disabled={visibleCount === 0} onClick={() => (close(), void exportSlides())}>
                  Download as PowerPoint
                </MenuItem>
                <MenuItem icon={<FileText />} disabled={!week} onClick={() => (close(), void exportPdfFile())}>
                  Download as PDF
                </MenuItem>
                <MenuItem icon={<Printer />} disabled={!week} onClick={() => (close(), setTimeout(() => window.print(), 50))}>
                  Print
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
          {toggleInHeader && controlsToggle}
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
              {editable ? "Switch to Edit to import a file, or start a week." : `The ${info.name} team hasn't added a sheet yet.`}
            </p>
          ) : (
          <>
          <p>Bring in last week’s sheet from a file, or start an empty one for this week.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button type="button" className={btn.primary} onClick={() => setEditing({ kind: "import" })}>
              <FileUp className="h-4 w-4" aria-hidden /> Import a file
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
          <div className={`no-print mb-3 flex flex-wrap items-center gap-2 ${tucked ? "hidden" : ""}`}>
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
            {canPickOfficer && (
              <select
                className={`${field} min-h-9 max-sm:basis-full sm:w-64`}
                aria-label="Filter by responsibility (officer or team)"
                value={officer}
                onChange={(event) => setOfficer(event.target.value)}
              >
                <option value="">All officers / teams</option>
                {officers.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.name} ({o.rows})
                  </option>
                ))}
                {unassigned > 0 && <option value={UNASSIGNED}>Not assigned ({unassigned})</option>}
              </select>
            )}
            <div className={`no-scrollbar -mx-3 flex min-w-0 gap-1.5 overflow-x-auto px-3 max-sm:order-last max-sm:basis-[calc(100%+1.5rem)] sm:mx-0 sm:flex-1 sm:px-0 ${canPickOfficer ? "sm:max-2xl:order-last sm:max-2xl:basis-full" : "sm:max-lg:order-last sm:max-lg:basis-full"}`} role="group" aria-label="Filter rows">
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
                ...(canSlides
                  ? [{ value: "slides" as const, label: <><Presentation className="h-4 w-4" aria-hidden /> <span className="max-sm:sr-only">Slides</span></>, title: "One slide for each row, to present" }]
                  : []),
                { value: "sheet", label: <><SheetIcon className="h-4 w-4" aria-hidden /> <span className="max-sm:sr-only">Sheet</span></>, title: "Spreadsheet view" },
                { value: "cards", label: <><LayoutGrid className="h-4 w-4" aria-hidden /> <span className="max-sm:sr-only">Cards</span></>, title: "Card view, best on phones" },
              ]}
            />
          </div>

          {filtered && (
            <p className="no-print mb-2 text-sm text-muted">
              Showing {visibleCount} of {stats?.total ?? 0} rows.{" "}
              <button type="button" className="font-semibold text-accent-ink underline" onClick={showAll}>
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
            filter === "today" && !query.trim() ? (
              <Empty title="No priorities for today">
                <p>Star a task to add it here.</p>
              </Empty>
            ) : (
              <Empty title="Nothing matches">
                <p>Try other words, or clear the filter.</p>
              </Empty>
            )
          ) : (
            <div className="scroll-mt-20 space-y-3" style={toolbarShown ? ({ "--toolbar-h": "52px" } as React.CSSProperties) : undefined}>
              {toolbarShown && (
                <SheetToolbar
                  cells={picked}
                  rows={pickedRows.length}
                  canUndo={canTravel("undo")}
                  canRedo={canTravel("redo")}
                  onUndo={() => travel("undo")}
                  onRedo={() => travel("redo")}
                  onSelectAll={selectAll}
                  textSize={textSize}
                  onTextSize={setTextSize}
                  onFormat={formatPicked}
                  onFill={fillPicked}
                  onAddRow={rowTools.addBelow}
                  onToggleDone={rowTools.toggleDone}
                  onOpenRow={() => pickedRows[0] && setEditing({ kind: "row", rowId: pickedRows[0] })}
                  onDeleteRows={rowTools.remove}
                />
              )}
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
                  // A print can pass for a phone's width half way through; shrinking then leaves blank pages behind.
                  zoom={narrow && !printing ? zoom : undefined}
                  layout={layout}
                  sections={visible}
                  tones={tones}
                  star={star}
                  serial={serial}
                  filtered={filtered}
                  flashId={flashId}
                  spotlight={spotlight}
                  readOnly={readOnly}
                  commentColumn={commentColumn}
                  extras={printing ? undefined : extras}
                  onOpenRow={(rowId, cell) => setEditing({ kind: "row", rowId, cell })}
                  onEditCell={(rowId, patch) => dispatch({ type: "updateRow", rowId, patch })}
                  selected={readOnly ? undefined : selected}
                  onSelectCell={selectCell}
                  selectedRows={readOnly ? undefined : selectedRows}
                  onSelectRow={readOnly ? undefined : selectRow}
                  onSelectAllRows={readOnly ? undefined : selectAllRows}
                  onMoveRows={readOnly ? undefined : moveRows}
                  onCellMenu={readOnly ? undefined : openCellMenu}
                  onOpenSection={(sectionId) => setEditing({ kind: "section", sectionId })}
                  onAddRow={(sectionId) => startNewRow(sectionId)}
                />
              </div>
              <div className={`screen-cards ${mode === "cards" ? "" : "hidden"}`}>
                <SheetCards
                  layout={layout}
                  sections={visible}
                  tones={tones}
                  star={star}
                  serial={serial}
                  filtered={filtered}
                  flashId={flashId}
                  spotlight={spotlight}
                  readOnly={readOnly}
                  commentColumn={commentColumn}
                  extras={printing ? undefined : extras}
                  onOpenRow={(rowId, cell) => setEditing({ kind: "row", rowId, cell })}
                  onOpenSection={(sectionId) => setEditing({ kind: "section", sectionId })}
                  onAddRow={(sectionId) => startNewRow(sectionId)}
                />
              </div>
              {mode === "slides" && (
                <div className="screen-slides">
                  <SlideDeck
                    key={week.weekOf}
                    slides={slidesOf(visible, tones)}
                    layout={layout}
                    footer={`${info.name} · ${weekRange(week.weekOf)}`}
                    placeKey={`slide:${pmu}:${week.weekOf}`}
                    priorities={marked}
                    star={star}
                    comments={comments}
                    commentBox={commentColumn ? (rowId) => commentBox(rowId, false) : undefined}
                    docs={extras}
                    editing={readOnly ? undefined : deckEditing}
                    picking={
                      readOnly
                        ? undefined
                        : {
                            rows: selectedRows,
                            set: (ids) => (setSelected(new Set()), setRowSel(ids)),
                            clear: () => setRowSel((now) => (now.size ? new Set() : now)),
                          }
                    }
                    selected={readOnly ? undefined : selected}
                    focusId={flashId}
                    printing={printing}
                    onLeaveSlide={clearCells}
                  />
                </div>
              )}
            </div>
          )}
        </>
      )}

      {week && !readOnly && mode !== "slides" && (
        <button
          type="button"
          onClick={() => setEditing({ kind: "addNote" })}
          aria-label="Add from a note or audio"
          className="no-print fixed bottom-[calc(9rem+env(safe-area-inset-bottom))] right-4 z-20 flex h-11 w-14 items-center justify-center rounded-2xl border border-line bg-surface text-accent-ink shadow-md active:scale-95 sm:hidden"
        >
          <Sparkles className="h-5 w-5" aria-hidden />
        </button>
      )}

      {week && !readOnly && mode !== "slides" && (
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
          sectionName={editingRow.section.component}
          serial={serial.get(editingRow.row.id) ?? null}
          focusCell={editing.cell}
          comment={commentBox(editingRow.row.id, false)}
          extras={extras}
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
          suggestions={suggestions}
          position={{
            serial: serial.get(editingRow.row.id) ?? null,
            first: week.sections[0].rows[0]?.id === editingRow.row.id,
            last: week.sections.at(-1)?.rows.at(-1)?.id === editingRow.row.id,
          }}
          comment={commentBox(editingRow.row.id, false)}
          // Documents can be changed here too when the editor was opened from the View mode.
          extras={{ ...extras, canUpload: editable }}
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

      {week && <CellPopup extras={extras} layout={layout} serial={serial} />}

      {!hidden && !readOnly && (mode === "slides" || (!narrow && mode === "sheet")) && week && selectedRows.size > 0 && (
        <SelectionBar
          noun={mode === "slides" ? "slide" : "row"}
          count={selectedRows.size}
          groups={week.sections}
          allDone={pickedDone}
          onMove={shiftPicked}
          onMoveToGroup={moveToGroup}
          onDuplicate={duplicatePicked}
          onToggleDone={rowTools.toggleDone}
          onDelete={rowTools.remove}
          onClear={clearSelection}
        />
      )}

      {!hidden && !readOnly && menu && pickedRows.length > 0 && (
        <CellMenu
          x={menu.x}
          y={menu.y}
          title={pickedRows.length > 1 ? `${pickedRows.length} rows` : `Row ${serial.get(pickedRows[0]) ?? ""}`}
          groups={menuActions(menu)}
          formatting={{ formats: picked.map((p) => p.row.formats?.[p.cell] ?? {}), onFormat: formatPicked, onFill: fillPicked }}
          onClose={closeMenu}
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
          onImport={createWeek}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
    </>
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
          <span className={label}>Week starting</span>
          <input type="date" className={`${field} min-h-11`} value={weekOf} onChange={(event) => setWeekOf(event.target.value)} />
          {weekOf && (
            <span className={`mt-1 block text-xs ${taken ? "text-danger" : "text-muted"}`}>
              {taken ? "A sheet for this week already exists." : weekRange(weekOf)}
            </span>
          )}
        </label>
        {current && (
          <div className={`${card} space-y-3 p-4`}>
            <label className="flex items-start gap-3">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-[var(--c-accent)]" checked={copy} onChange={(event) => setCopy(event.target.checked)} />
              <span>
                <span className="block text-sm font-medium">Carry over rows from {weekRange(current.weekOf)}</span>
                <span className="block text-xs text-muted">
                  Status and next steps come along for you to update.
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
  onImport,
  onClose,
}: {
  pmu: PmuId;
  existing: string[];
  onImport: (body: { weekOf: string; sections: Section[]; replace: boolean }) => Promise<boolean>;
  onClose: () => void;
}) {
  const layout = PMUS[pmu].layout;
  const [result, setResult] = useState<(ImportResult & { fileName: string }) | null>(null);
  // Whoever uploads says which week the file is for. Nothing is picked for them.
  const [picked, setPicked] = useState("");
  const [otherDate, setOtherDate] = useState(false);
  const weekOf = picked ? uploadWeek(existing, picked) : "";
  const thisWeek = mondayOf(todayISO());
  const choices = [
    { title: "Last week", date: addDays(thisWeek, -7) },
    { title: "This week", date: thisWeek },
    { title: "Next week", date: addDays(thisWeek, 7) },
  ];
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  /** How far the reading has got, which for a picture takes a while. */
  const [progress, setProgress] = useState("");
  const taken = existing.includes(weekOf);

  const read = async (files: File[]) => {
    if (files.length === 0) return;
    setError("");
    setResult(null);
    setProgress("Reading…");
    setBusy(true);
    try {
      const parsed = await importFiles(files, layout, setProgress);
      if (parsed.rowCount === 0) throw new Error("No rows were found under the header.");
      setResult({ ...parsed, fileName: files.length > 1 ? `${files.length} pictures` : files[0].name });
    } catch (err) {
      setError(err instanceof Error ? err.message : "That file couldn't be read.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      title="Import a sheet"
      subtitle={`Brings a ${PMUS[pmu].name} sheet in as a week, from Excel, CSV, PDF, Word or a picture of it.`}
      onClose={onClose}
      footer={
        <div className="flex gap-2">
          <button
            type="button"
            className={`${btn.primary} min-h-11 flex-1 sm:flex-none sm:px-6`}
            disabled={!result || busy || !weekOf}
            onClick={async () => {
              if (!result) return;
              if (taken && !window.confirm(`Replace the existing sheet for ${weekRange(weekOf)} with this file? Comments, documents and stars on that sheet will be removed.`)) return;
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
          <span className="text-sm font-semibold">{result ? result.fileName : "Choose a file"}</span>
          <span className="text-xs text-muted" role="status">
            {busy && !result ? progress : "Excel, CSV, PDF, Word, or pictures and scans of the pages"}
          </span>
          <input
            type="file"
            accept={IMPORT_ACCEPT}
            multiple
            disabled={busy}
            className="sr-only"
            onChange={(event) => {
              void read([...(event.target.files ?? [])]);
              event.target.value = "";
            }}
          />
        </label>
        {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        {result && (
          <>
            {result.warnings?.map((warning) => (
              <p key={warning} className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
                {warning}
              </p>
            ))}
            {/\.pdf$/i.test(result.fileName) && (
              <p className="text-sm text-muted">A PDF stores only how the page looks, so check the sheet once after importing.</p>
            )}
            <div className={`${card} p-4`}>
              <p className="text-sm font-semibold">
                Found {result.rowCount} rows in {result.sections.length} {SECTION_NAME[layout].toLowerCase()}
                {result.sections.length === 1 ? "" : "s"}
              </p>
              <ul className="mt-2 max-h-48 space-y-1 overflow-auto text-sm text-muted">
                {result.sections.map((s) => (
                  <li key={s.id} className="flex justify-between gap-3">
                    <span className="min-w-0 break-words">{s.component}</span>
                    <span className="shrink-0 tabular-nums">{s.rows.length}</span>
                  </li>
                ))}
              </ul>
            </div>
            <fieldset>
              <legend className={label}>Which week is this file for?</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {choices.map((choice) => {
                  const on = !otherDate && picked === choice.date;
                  return (
                    <label
                      key={choice.title}
                      className={`cursor-pointer rounded-xl border p-3 focus-within:ring-2 focus-within:ring-accent ${on ? "border-accent bg-accent-soft" : "border-line hover:border-accent"}`}
                    >
                      <input
                        type="radio"
                        name="upload-week"
                        className="sr-only"
                        checked={on}
                        onChange={() => {
                          setOtherDate(false);
                          setPicked(choice.date);
                        }}
                      />
                      <span className="block text-sm font-semibold">{choice.title}</span>
                      <span className="block text-xs text-muted">{weekRange(choice.date)}</span>
                    </label>
                  );
                })}
              </div>
              <label className="mt-3 flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="upload-week"
                  className="h-4 w-4 accent-[var(--c-accent)]"
                  checked={otherDate}
                  onChange={() => {
                    setOtherDate(true);
                    setPicked("");
                  }}
                />
                Another week
              </label>
              {otherDate && (
                <input type="date" aria-label="Any date in that week" className={`${field} mt-2 min-h-11`} value={picked} onChange={(event) => setPicked(event.target.value)} />
              )}
              <p className={`mt-2 text-xs ${taken ? "text-warn" : "text-muted"}`} role="status">
                {result.weekOf && (!weekOf || mondayOf(result.weekOf) !== mondayOf(weekOf)) ? `The file is dated ${weekRange(result.weekOf)}. ` : ""}
                {!weekOf ? "Pick a week to import." : taken ? `A sheet for ${weekRange(weekOf)} exists and will be replaced.` : `Saves as ${weekRange(weekOf)}.`}
              </p>
            </fieldset>
          </>
        )}
      </div>
    </Sheet>
  );
}
