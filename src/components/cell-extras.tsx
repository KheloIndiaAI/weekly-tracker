// The comments and documents on single cells: their markers on the sheet, the small box that opens beside a cell,
// and the same in an opened row.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { MessageSquarePlus, Paperclip, RefreshCw, Trash2, Upload, X } from "lucide-react";
import {
  CELL_NOTE_MAX,
  cellLabel,
  contentCells,
  DOCUMENT_ACCEPT,
  DOCUMENT_MAX_BYTES,
  documentType,
  formatSize,
  type CellDocument,
} from "@/lib/cells";
import { relativeTime } from "@/lib/dates";
import type { FillCell, Row } from "@/lib/sheet";
import type { Layout } from "@/lib/users";
import { btn, SaveTick } from "./ui";
import type { CellExtras, PopupKind } from "./use-cell-extras";

/** Where a document opens: the browser shows some kinds itself, the app's own reading page the Office ones. */
export const documentHref = (pmu: string, document: CellDocument): string =>
  documentType(document.name)?.opens === "viewer" ? `/view/${pmu}/${document.id}` : `/api/pmus/${pmu}/documents/${document.id}`;

/** Keeps a click or key press on a marker from also editing the cell or opening the row. */
const keepOff = {
  onClick: (event: MouseEvent) => event.stopPropagation(),
  onKeyDown: (event: KeyboardEvent) => event.stopPropagation(),
};

/** A cell's corner marker for a comment, as in Excel, its document count, and the buttons to add either. */
export function CellMarks({ rowId, cell, extras }: { rowId: string; cell: FillCell; extras: CellExtras }) {
  const note = extras.noteAt(rowId, cell);
  const count = extras.documentsAt(rowId, cell).length;
  const open = (kind: PopupKind) => (event: MouseEvent<HTMLElement>) =>
    extras.open(rowId, cell, kind, (event.currentTarget.closest("td") ?? event.currentTarget).getBoundingClientRect());
  return (
    <span className="no-print" {...keepOff}>
      {note && <button type="button" className="note-mark" aria-label="Comment on this cell" title={note.body} onClick={open("note")} />}
      <span className="cell-corner">
        {extras.canNote && !note && (
          <button type="button" className="cell-tool" aria-label="Add a comment to this cell" title="Add a comment" onClick={open("note")}>
            <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
        {count > 0 ? (
          <button type="button" className="doc-mark" aria-label={`${count} ${count === 1 ? "document" : "documents"} on this cell`} title="Documents" onClick={open("documents")}>
            <Paperclip className="h-3 w-3" aria-hidden />
            {count}
          </button>
        ) : (
          extras.canUpload && (
            <button type="button" className="cell-tool" aria-label="Attach a document to this cell" title="Attach a document" onClick={open("documents")}>
              <Paperclip className="h-3.5 w-3.5" aria-hidden />
            </button>
          )
        )}
      </span>
    </span>
  );
}

/** What a card shows for its cells that carry something. */
export function CellChips({ row, layout, extras }: { row: Row; layout: Layout; extras: CellExtras }) {
  const cells = contentCells(layout).filter((cell) => extras.noteAt(row.id, cell) || extras.documentsAt(row.id, cell).length);
  if (cells.length === 0) return null;
  return (
    <div className="no-print mt-1 flex flex-wrap gap-1.5">
      {cells.map((cell) => {
        const note = extras.noteAt(row.id, cell);
        const count = extras.documentsAt(row.id, cell).length;
        const chip = "inline-flex min-h-8 items-center gap-1 rounded-full border border-line bg-surface px-2.5 text-xs font-medium text-muted";
        return (
          <span key={cell} className="inline-flex gap-1">
            {note && (
              <button type="button" className={chip} onClick={(event) => extras.open(row.id, cell, "note", event.currentTarget.getBoundingClientRect())}>
                <span aria-hidden className="h-0 w-0 border-l-8 border-t-8 border-l-transparent border-t-[var(--tx-red)]" />
                Comment · {cellLabel(layout, cell)}
              </button>
            )}
            {count > 0 && (
              <button type="button" className={chip} onClick={(event) => extras.open(row.id, cell, "documents", event.currentTarget.getBoundingClientRect())}>
                <Paperclip className="h-3 w-3" aria-hidden /> {count} · {cellLabel(layout, cell)}
              </button>
            )}
          </span>
        );
      })}
    </div>
  );
}

/** A private comment being written. It saves on the tick, on Ctrl + Enter, or when you click away; Esc puts it back. */
function NoteEditor({
  initial,
  autoFocus,
  onSave,
  onDone,
}: {
  initial: string;
  autoFocus?: boolean;
  onSave: (body: string) => Promise<boolean>;
  /** Closes the box. Left out where the editor stays on screen. */
  onDone?: () => void;
}) {
  const [text, setText] = useState(initial);
  const typed = useRef(text);
  typed.current = text;
  const saved = useRef(initial);
  const area = useRef<HTMLTextAreaElement>(null);
  // Focused once the box beside the cell is in place, and without moving the page to it.
  const focusFirst = useRef(autoFocus);
  useEffect(() => {
    if (focusFirst.current) area.current?.focus({ preventScroll: true });
  }, []);

  const commit = () => {
    const next = typed.current.trim();
    const before = saved.current;
    if (next === before) return;
    saved.current = next;
    // A save that fails is tried again at the next chance.
    void onSave(next).then((ok) => {
      if (!ok) saved.current = before;
    });
  };
  // Closing the box takes the text area away before it can lose the focus, so what was typed is saved here.
  const saveOnLeave = useRef(commit);
  saveOnLeave.current = commit;
  useEffect(() => () => saveOnLeave.current(), []);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      // Not the dialog's Escape as well.
      event.preventDefault();
      event.stopPropagation();
      typed.current = saved.current;
      setText(saved.current);
      onDone?.();
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.stopPropagation();
      commit();
      onDone?.();
    }
  };

  return (
    <div>
      <textarea
        ref={area}
        value={text}
        maxLength={CELL_NOTE_MAX}
        aria-label="Your comment on this cell"
        placeholder="Write a comment…"
        className="block min-h-20 w-full resize-none rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm leading-relaxed outline-none [field-sizing:content] focus:border-accent"
        onFocus={(event) => event.target.setSelectionRange(event.target.value.length, event.target.value.length)}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
      />
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <SaveTick
          onSave={() => {
            commit();
            onDone?.();
          }}
        />
        {initial && (
          <button
            type="button"
            className="inline-flex min-h-8 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-muted hover:bg-danger-soft hover:text-danger"
            // Keeps the text area from saving the old text just before it is deleted.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (!window.confirm("Delete this comment?")) return;
              typed.current = "";
              setText("");
              commit();
              onDone?.();
            }}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete
          </button>
        )}
      </div>
      <p className="mt-1 text-[11px] text-muted">Not shown to the super admin.</p>
    </div>
  );
}

/** A button that picks a file. */
function FilePick({ label, multiple, className, onPick, children }: { label: string; multiple?: boolean; className: string; onPick: (files: File[]) => void; children: React.ReactNode }) {
  return (
    <label className={`cursor-pointer focus-within:ring-2 focus-within:ring-accent ${className}`} title={label}>
      {children}
      <input
        type="file"
        className="sr-only"
        aria-label={label}
        accept={DOCUMENT_ACCEPT}
        multiple={multiple}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          // Cleared, so the same file can be picked again.
          event.target.value = "";
          if (files.length) onPick(files);
        }}
      />
    </label>
  );
}

function DocumentList({ extras, documents }: { extras: CellExtras; documents: CellDocument[] }) {
  const tool = "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink";
  return (
    <ul className="divide-y divide-line">
      {documents.map((document) => (
        <li key={document.id} className="flex items-center gap-1 py-1.5">
          <a href={documentHref(extras.pmu, document)} target="_blank" rel="noopener" className="min-w-0 flex-1">
            <span className="block break-all text-sm font-medium text-accent-ink underline underline-offset-2">{document.name}</span>
            <span className="block text-[11px] text-muted">
              {formatSize(document.size)} · {relativeTime(document.uploadedAt)}
            </span>
          </a>
          {extras.canUpload && (
            <>
              <FilePick label={`Replace ${document.name}`} className={tool} onPick={([file]) => void extras.replace(document, file)}>
                <RefreshCw className="h-4 w-4" aria-hidden />
              </FilePick>
              <button
                type="button"
                className={`${tool} hover:bg-danger-soft hover:text-danger`}
                aria-label={`Delete ${document.name}`}
                title="Delete"
                onClick={() => window.confirm(`Delete “${document.name}”?`) && void extras.remove(document)}
              >
                <Trash2 className="h-4 w-4" aria-hidden />
              </button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/** A cell's comment and documents inside an opened row. */
export function CellExtrasInline({ rowId, cell, extras }: { rowId: string; cell: FillCell; extras: CellExtras }) {
  const [adding, setAdding] = useState(false);
  const note = extras.noteAt(rowId, cell);
  const documents = extras.documentsAt(rowId, cell);
  const writing = extras.canNote && (note || adding);
  if (!extras.canNote && documents.length === 0) return null;
  const add = "inline-flex min-h-8 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium text-muted hover:bg-raised hover:text-ink";
  return (
    <div className="mt-1 space-y-1">
      {writing && (
        <NoteEditor
          key={note?.updatedAt ?? "new"}
          initial={note?.body ?? ""}
          autoFocus={!note}
          onSave={(body) => {
            if (!body) setAdding(false);
            return extras.saveNote(rowId, cell, body);
          }}
        />
      )}
      {documents.length > 0 && <DocumentList extras={extras} documents={documents} />}
      <div className="flex flex-wrap gap-1">
        {extras.canNote && !writing && (
          <button type="button" className={add} onClick={() => setAdding(true)}>
            <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden /> Comment
          </button>
        )}
        {extras.canUpload && (
          <FilePick label="Attach documents to this cell" multiple className={add} onPick={(files) => void extras.upload(rowId, cell, files)}>
            <Paperclip className="h-3.5 w-3.5" aria-hidden /> Attach
          </FilePick>
        )}
      </div>
    </div>
  );
}

/** The small box beside a cell, for its comment or its documents. Clicking elsewhere or Esc closes it. */
export function CellPopup({ extras, layout, serial }: { extras: CellExtras; layout: Layout; serial: ReadonlyMap<string, number> }) {
  const { popup, close } = extras;
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  const open = popup !== null;

  // Placed under the cell, or above it when there is no room below. It stays with the page as that scrolls.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !popup) return;
    const { anchor } = popup;
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const left = Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8));
    const above = anchor.bottom + height + 8 > window.innerHeight && anchor.top - height - 8 > 0;
    // On the page it scrolls along; inside a slideshow, which fills the window, it doesn't.
    const onPage = el.parentElement === document.body;
    el.style.left = `${left + (onPage ? window.scrollX : 0)}px`;
    el.style.top = `${(above ? anchor.top - height - 6 : anchor.bottom + 6) + (onPage ? window.scrollY : 0)}px`;
  }, [popup]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) closeRef.current();
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!popup) return null;
  const { rowId, cell, kind } = popup;
  const note = extras.noteAt(rowId, cell);
  const documents = extras.documentsAt(rowId, cell);
  // A slideshow hides the page, so the box goes inside the show, where files are only opened.
  const show = document.querySelector<HTMLElement>("[data-popup-host]");
  const shown = show ? { ...extras, canUpload: false } : extras;
  const title = `${kind === "note" ? "Comment" : "Documents"} · ${cellLabel(layout, cell)}, row ${serial.get(rowId) ?? ""}`;
  return createPortal(
    <div ref={ref} role="dialog" aria-label={title} data-cell-popup data-keeps-selection className="no-print animate-rise absolute z-50 cursor-auto w-[min(20rem,calc(100vw-16px))] rounded-xl border border-line-strong bg-surface p-2.5 text-ink shadow-xl">
      <div className="mb-1.5 flex items-start gap-2">
        <p className="min-w-0 flex-1 text-xs font-semibold text-muted">{title}</p>
        <button type="button" className="-mr-1 -mt-1 inline-flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-raised" aria-label="Close" onClick={close}>
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      {kind === "note" ? (
        extras.canNote && (
          <NoteEditor key={`${rowId}:${cell}`} initial={note?.body ?? ""} autoFocus onSave={(body) => extras.saveNote(rowId, cell, body)} onDone={close} />
        )
      ) : (
        <>
          {documents.length > 0 ? <DocumentList extras={shown} documents={documents} /> : <p className="py-1 text-sm text-muted">No documents on this cell yet.</p>}
          {shown.canUpload && (
            <>
              <FilePick label="Upload documents" multiple className={`${btn.secondary} mt-2 w-full justify-center`} onPick={(files) => void extras.upload(rowId, cell, files)}>
                <Upload className="h-4 w-4" aria-hidden /> Upload
              </FilePick>
              <p className="mt-1 text-[11px] text-muted">PDF, Word, Excel, pictures and more, up to {DOCUMENT_MAX_BYTES / 1024 / 1024} MB each.</p>
            </>
          )}
        </>
      )}
    </div>,
    show ?? document.body
  );
}
