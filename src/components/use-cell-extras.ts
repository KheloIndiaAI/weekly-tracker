// The comments and documents attached to the cells of one week's sheet, and the changes made to them.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import {
  cellKey,
  DOCUMENT_MAX_BYTES,
  documentType,
  type CellDocument,
  type CellNote,
} from "@/lib/cells";
import type { FillCell } from "@/lib/sheet";
import type { PmuId } from "@/lib/users";
import { useToast } from "./toast";

export type PopupKind = "note" | "documents";

/** The small box open beside a cell. */
export interface CellPopupState {
  rowId: string;
  cell: FillCell;
  kind: PopupKind;
  /** Where the cell, marker or button that opened it is on screen. */
  anchor: DOMRect;
}

export interface CellExtras {
  pmu: PmuId;
  /** The PMU's own login writes private cell comments. */
  canNote: boolean;
  /** The PMU's own login adds, replaces and deletes documents, while editing. */
  canUpload: boolean;
  noteAt: (rowId: string, cell: FillCell) => CellNote | undefined;
  documentsAt: (rowId: string, cell: FillCell) => CellDocument[];
  open: (rowId: string, cell: FillCell, kind: PopupKind, anchor: DOMRect) => void;
  popup: CellPopupState | null;
  close: () => void;
  /** Empty text takes the comment away. Resolves to true once saved. */
  saveNote: (rowId: string, cell: FillCell, body: string) => Promise<boolean>;
  upload: (rowId: string, cell: FillCell, files: File[]) => Promise<void>;
  replace: (document: CellDocument, file: File) => Promise<void>;
  remove: (document: CellDocument) => Promise<void>;
}

interface Loaded {
  weekOf: string | null;
  notes: CellNote[];
  documents: CellDocument[];
}

const NOTHING: Loaded = { weekOf: null, notes: [], documents: [] };

/** Why a file can't be attached, before it is sent anywhere. */
function problemWith(file: File): string | null {
  if (!documentType(file.name)) return `“${file.name}” is a kind of file that can't be attached.`;
  if (file.size > DOCUMENT_MAX_BYTES) return `“${file.name}” is larger than ${DOCUMENT_MAX_BYTES / 1024 / 1024} MB.`;
  if (file.size === 0) return `“${file.name}” is empty.`;
  return null;
}

const asForm = (file: File) => {
  const form = new FormData();
  form.set("file", file);
  return form;
};

export function useCellExtras(pmu: PmuId, weekOf: string | null, { canNote, canUpload }: { canNote: boolean; canUpload: boolean }): CellExtras {
  const { show, fail } = useToast();
  const [loaded, setLoaded] = useState<Loaded>(NOTHING);
  const [popup, setPopup] = useState<CellPopupState | null>(null);
  /** Counts the changes made here, so a reading that started before one never undoes it. */
  const changes = useRef(0);

  const load = useCallback(async () => {
    if (!weekOf) return;
    const before = changes.current;
    try {
      const data = await api<{ notes: CellNote[]; documents: CellDocument[] }>(`/api/pmus/${pmu}/weeks/${weekOf}/cells`);
      if (before === changes.current) setLoaded({ weekOf, ...data });
    } catch {
      // Offline or signed out: the next reading tries again.
    }
  }, [pmu, weekOf]);

  useEffect(() => {
    setPopup(null);
    void load();
    const tick = () => document.visibilityState === "visible" && void load();
    const timer = window.setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load]);

  /** Applies a change that has been saved, unless another week is on screen by now. */
  const change = useCallback((week: string, update: (value: Loaded) => Loaded) => {
    changes.current++;
    setLoaded((value) => (value.weekOf === week ? update(value) : value));
  }, []);

  const current = loaded.weekOf === weekOf ? loaded : NOTHING;
  const notes = useMemo(() => new Map(current.notes.map((note) => [cellKey(note.rowId, note.cell), note])), [current.notes]);
  const documents = useMemo(() => {
    const map = new Map<string, CellDocument[]>();
    for (const document of current.documents) {
      const key = cellKey(document.rowId, document.cell);
      map.set(key, [...(map.get(key) ?? []), document]);
    }
    return map;
  }, [current.documents]);

  const saveNote: CellExtras["saveNote"] = async (rowId, cell, body) => {
    if (!weekOf) return false;
    try {
      const { note } = await api<{ note: CellNote | null }>(`/api/pmus/${pmu}/weeks/${weekOf}/cells/${rowId}/${cell}/note`, "PUT", { body });
      change(weekOf, (value) => ({
        ...value,
        notes: [...value.notes.filter((n) => n.rowId !== rowId || n.cell !== cell), ...(note ? [note] : [])],
      }));
      show(note ? "Comment saved" : "Comment deleted");
      return true;
    } catch (err) {
      fail(err);
      return false;
    }
  };

  const upload: CellExtras["upload"] = async (rowId, cell, files) => {
    if (!weekOf) return;
    for (const file of files) {
      const problem = problemWith(file);
      if (problem) {
        fail(new Error(problem));
        continue;
      }
      try {
        const { document } = await api<{ document: CellDocument }>(`/api/pmus/${pmu}/weeks/${weekOf}/cells/${rowId}/${cell}/documents`, "POST", asForm(file));
        change(weekOf, (value) => ({ ...value, documents: [...value.documents, document] }));
        show(`Uploaded ${document.name}`);
      } catch (err) {
        fail(err);
      }
    }
  };

  const replace: CellExtras["replace"] = async (old, file) => {
    if (!weekOf) return;
    const problem = problemWith(file);
    if (problem) return fail(new Error(problem));
    try {
      const { document } = await api<{ document: CellDocument }>(`/api/pmus/${pmu}/documents/${old.id}`, "PUT", asForm(file));
      change(weekOf, (value) => ({ ...value, documents: value.documents.map((d) => (d.id === old.id ? document : d)) }));
      show(`Replaced with ${document.name}`);
    } catch (err) {
      fail(err);
    }
  };

  const remove: CellExtras["remove"] = async (old) => {
    if (!weekOf) return;
    try {
      await api(`/api/pmus/${pmu}/documents/${old.id}`, "DELETE");
      change(weekOf, (value) => ({ ...value, documents: value.documents.filter((d) => d.id !== old.id) }));
      show(`Deleted ${old.name}`);
    } catch (err) {
      fail(err);
    }
  };

  return {
    pmu,
    canNote,
    canUpload,
    noteAt: (rowId, cell) => notes.get(cellKey(rowId, cell)),
    documentsAt: (rowId, cell) => documents.get(cellKey(rowId, cell)) ?? [],
    open: (rowId, cell, kind, anchor) => setPopup({ rowId, cell, kind, anchor }),
    popup,
    close: () => setPopup(null),
    saveNote,
    upload,
    replace,
    remove,
  };
}
