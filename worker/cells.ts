// What is attached to single cells of a sheet.
//  - Comments are private to the PMU's own login: the super admin is never sent them.
//  - Documents are opened by anyone who can open the PMU, and added, replaced or deleted by its own login or the super admin.
import {
  cleanFileName,
  DOCUMENT_MAX_BYTES,
  DOCUMENTS_PER_CELL,
  documentType,
  isContentCell,
  type CellDocument,
  type CellNote,
} from "../src/lib/cells";
import { newId, type FillCell, type Section } from "../src/lib/sheet";
import { canAccess, canEdit, isOwnLogin, isPmuId, type PmuId, type User } from "../src/lib/users";
import { cellNoteSchema, formatZodError } from "../src/lib/validation";
import { body, fail, json } from "./http";

/** The size of each stored piece of a file. In base64 it stays under D1's 2 MB limit for a value. */
const PART_BYTES = 1_125_000;
const OWNER_ONLY = "Only the PMU's own login can add or change cell comments.";
const EDITORS_ONLY = "Only the PMU's own login and the super admin can add or change documents.";

interface NoteRow {
  row_id: string;
  cell: FillCell;
  body: string;
  updated_at: string;
}

interface DocumentRow {
  id: string;
  week_of: string;
  row_id: string;
  cell: FillCell;
  name: string;
  size: number;
  uploaded_at: string;
}

const toNote = (row: NoteRow): CellNote => ({ rowId: row.row_id, cell: row.cell, body: row.body, updatedAt: row.updated_at });

const toDocument = (row: DocumentRow): CellDocument => ({
  id: row.id,
  rowId: row.row_id,
  cell: row.cell,
  name: row.name,
  size: row.size,
  uploadedAt: row.uploaded_at,
});

interface Cell {
  pmu: PmuId;
  weekOf: string;
  rowId: string;
  cell: FillCell;
}

// ---------- Base64 ----------

// The runtime's own conversion is far quicker; the fallbacks are for older ones.
type Base64Bytes = Uint8Array & { toBase64?: () => string };
type Base64Reader = { fromBase64?: (text: string) => Uint8Array };

function toBase64(bytes: Base64Bytes): string {
  if (bytes.toBase64) return bytes.toBase64();
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

function fromBase64(text: string): Uint8Array {
  const native = (Uint8Array as unknown as Base64Reader).fromBase64;
  if (native) return native(text);
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

// ---------- Listing and comments ----------

async function listCells(db: D1Database, pmu: PmuId, weekOf: string, withNotes: boolean): Promise<Response> {
  const documents = await db
    .prepare("SELECT * FROM documents WHERE pmu = ? AND week_of = ? ORDER BY uploaded_at")
    .bind(pmu, weekOf)
    .all<DocumentRow>();
  const notes = withNotes
    ? (await db.prepare("SELECT row_id, cell, body, updated_at FROM cell_notes WHERE pmu = ? AND week_of = ?").bind(pmu, weekOf).all<NoteRow>()).results
    : [];
  return json({ documents: documents.results.map(toDocument), notes: notes.map(toNote) });
}

async function saveNote(req: Request, db: D1Database, { pmu, weekOf, rowId, cell }: Cell): Promise<Response> {
  const parsed = cellNoteSchema.safeParse(await body(req));
  if (!parsed.success) return fail(formatZodError(parsed.error), 400);
  const text = parsed.data.body;
  if (!text) {
    await db.prepare("DELETE FROM cell_notes WHERE pmu = ? AND week_of = ? AND row_id = ? AND cell = ?").bind(pmu, weekOf, rowId, cell).run();
    return json({ note: null });
  }
  const note: CellNote = { rowId, cell, body: text, updatedAt: new Date().toISOString() };
  await db
    .prepare(
      `INSERT INTO cell_notes (pmu, week_of, row_id, cell, body, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT (pmu, week_of, row_id, cell) DO UPDATE SET body = ?5, updated_at = ?6`
    )
    .bind(pmu, weekOf, rowId, cell, text, note.updatedAt)
    .run();
  return json({ note });
}

// ---------- Documents ----------

/** The file sent with a request, checked; or the response saying what is wrong with it. */
async function readUpload(req: Request): Promise<{ name: string; bytes: Uint8Array } | Response> {
  const tooLarge = `Files up to ${DOCUMENT_MAX_BYTES / 1024 / 1024} MB can be attached.`;
  // Turned away before the whole body is read, with room for the form around the file.
  if (Number(req.headers.get("Content-Length")) > DOCUMENT_MAX_BYTES + 64 * 1024) return fail(tooLarge, 413);
  const file = (await req.formData().catch(() => null))?.get("file") as File | string | null | undefined;
  if (!file || typeof file === "string" || file.size === 0) return fail("No file was received. Try again.", 400);
  if (file.size > DOCUMENT_MAX_BYTES) return fail(tooLarge, 413);
  const name = cleanFileName(file.name);
  if (!documentType(name)) return fail("That kind of file can't be attached.", 415);
  return { name, bytes: new Uint8Array(await file.arrayBuffer()) };
}

const dropParts = (db: D1Database, id: string) => db.prepare("DELETE FROM document_parts WHERE document_id = ?").bind(id).run();

/** The pieces go in first and the document last, so a half-saved file is never listed. */
async function storeDocument(db: D1Database, { pmu, weekOf, rowId, cell }: Cell, name: string, bytes: Uint8Array): Promise<CellDocument> {
  const document: CellDocument = { id: newId(), rowId, cell, name, size: bytes.length, uploadedAt: new Date().toISOString() };
  try {
    for (let part = 0; part * PART_BYTES < bytes.length; part++) {
      await db
        .prepare("INSERT INTO document_parts (document_id, part, data) VALUES (?, ?, ?)")
        .bind(document.id, part, toBase64(bytes.subarray(part * PART_BYTES, (part + 1) * PART_BYTES)))
        .run();
    }
    await db
      .prepare("INSERT INTO documents (id, pmu, week_of, row_id, cell, name, size, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(document.id, pmu, weekOf, rowId, cell, name, document.size, document.uploadedAt)
      .run();
  } catch (err) {
    await dropParts(db, document.id);
    throw err;
  }
  return document;
}

async function removeDocument(db: D1Database, id: string): Promise<void> {
  await db.prepare("DELETE FROM documents WHERE id = ?").bind(id).run();
  await dropParts(db, id);
}

const findDocument = (db: D1Database, pmu: PmuId, id: string) =>
  db.prepare("SELECT * FROM documents WHERE id = ? AND pmu = ?").bind(id, pmu).first<DocumentRow>();

const GONE = "That document has been deleted.";

async function addDocument(req: Request, db: D1Database, cell: Cell): Promise<Response> {
  const upload = await readUpload(req);
  if (upload instanceof Response) return upload;
  const count = await db
    .prepare("SELECT COUNT(*) AS n FROM documents WHERE pmu = ? AND week_of = ? AND row_id = ? AND cell = ?")
    .bind(cell.pmu, cell.weekOf, cell.rowId, cell.cell)
    .first<{ n: number }>();
  if ((count?.n ?? 0) >= DOCUMENTS_PER_CELL) return fail(`A cell holds up to ${DOCUMENTS_PER_CELL} documents.`, 409);
  return json({ document: await storeDocument(db, cell, upload.name, upload.bytes) }, 201);
}

/** The new file takes the old one's place in the cell. */
async function replaceDocument(req: Request, db: D1Database, pmu: PmuId, id: string): Promise<Response> {
  const old = await findDocument(db, pmu, id);
  if (!old) return fail(GONE, 404);
  const upload = await readUpload(req);
  if (upload instanceof Response) return upload;
  const document = await storeDocument(db, { pmu, weekOf: old.week_of, rowId: old.row_id, cell: old.cell }, upload.name, upload.bytes);
  await removeDocument(db, id);
  return json({ document });
}

async function deleteDocument(db: D1Database, pmu: PmuId, id: string): Promise<Response> {
  if (!(await findDocument(db, pmu, id))) return fail(GONE, 404);
  await removeDocument(db, id);
  return json({ ok: true });
}

/** A header value for a file name of any language, with a plain fallback. */
function disposition(kind: "inline" | "attachment", name: string): string {
  const plain = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${kind}; filename="${plain}"; filename*=UTF-8''${encoded}`;
}

/** The file itself. Its type comes from the list of allowed kinds, and the browser is told not to guess another. */
async function sendDocument(db: D1Database, pmu: PmuId, id: string): Promise<Response> {
  const row = await findDocument(db, pmu, id);
  const kind = row && documentType(row.name);
  if (!row || !kind) return fail(GONE, 404);
  const parts: Uint8Array[] = [];
  for (let part = 0; part * PART_BYTES < row.size; part++) {
    const stored = await db.prepare("SELECT data FROM document_parts WHERE document_id = ? AND part = ?").bind(id, part).first<{ data: string }>();
    if (!stored) return fail(GONE, 404);
    parts.push(fromBase64(stored.data));
  }
  return new Response(new Blob(parts), {
    headers: {
      "Content-Type": kind.type,
      "Content-Disposition": disposition(kind.opens === "browser" ? "inline" : "attachment", row.name),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Cross-Origin-Resource-Policy": "same-origin",
      // Nothing in an attached file may run as part of the app. Browsers' PDF readers refuse a sandbox, and need none.
      ...(kind.type === "application/pdf" ? {} : { "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" }),
    },
  });
}

/** A week that is deleted or replaced takes its cells' comments and documents with it. */
export async function removeWeekCells(db: D1Database, pmu: PmuId, weekOf: string): Promise<void> {
  try {
    await db.batch([
      db.prepare("DELETE FROM document_parts WHERE document_id IN (SELECT id FROM documents WHERE pmu = ? AND week_of = ?)").bind(pmu, weekOf),
      db.prepare("DELETE FROM documents WHERE pmu = ? AND week_of = ?").bind(pmu, weekOf),
      db.prepare("DELETE FROM cell_notes WHERE pmu = ? AND week_of = ?").bind(pmu, weekOf),
    ]);
  } catch (err) {
    console.error("[cells] could not remove:", err);
  }
}

// ---------- Routes ----------

const WEEK_CELLS = /^\/api\/pmus\/([a-z-]+)\/weeks\/(\d{4}-\d{2}-\d{2})\/cells(?:\/([A-Za-z0-9_-]{1,64})\/([A-Za-z]{1,32})\/(note|documents))?$/;
const ONE_DOCUMENT = /^\/api\/pmus\/([a-z-]+)\/documents\/([A-Za-z0-9_-]{1,64})$/;

/** Answers the requests about cells, or returns null for any other path. */
export async function cellsRoute(
  req: Request,
  db: D1Database,
  user: User,
  path: string,
  sectionsOf: (pmu: PmuId, weekOf: string) => Promise<Section[] | null>
): Promise<Response | null> {
  const method = req.method;

  const document = path.match(ONE_DOCUMENT);
  if (document) {
    const [, pmu, id] = document;
    if (!isPmuId(pmu)) return fail("No such PMU", 404);
    if (!canAccess(user, pmu)) return fail("This login can't open that PMU.", 403);
    if (method === "GET") return sendDocument(db, pmu, id);
    if (method !== "PUT" && method !== "DELETE") return fail("Method not allowed", 405);
    if (!canEdit(user, pmu)) return fail(EDITORS_ONLY, 403);
    return method === "PUT" ? replaceDocument(req, db, pmu, id) : deleteDocument(db, pmu, id);
  }

  const match = path.match(WEEK_CELLS);
  if (!match) return null;
  const [, pmu, weekOf, rowId, cell, kind] = match;
  if (!isPmuId(pmu)) return fail("No such PMU", 404);
  if (!canAccess(user, pmu)) return fail("This login can't open that PMU.", 403);
  if (!rowId) {
    return method === "GET" ? listCells(db, pmu, weekOf, isOwnLogin(user, pmu)) : fail("Method not allowed", 405);
  }
  if (kind === "note" ? !isOwnLogin(user, pmu) : !canEdit(user, pmu)) return fail(kind === "note" ? OWNER_ONLY : EDITORS_ONLY, 403);
  if (!isContentCell(cell)) return fail("Not found", 404);
  if (method !== (kind === "note" ? "PUT" : "POST")) return fail("Method not allowed", 405);
  const sections = await sectionsOf(pmu, weekOf);
  if (!sections) return fail("That week's sheet no longer exists.", 404);
  if (!sections.some((s) => s.rows.some((r) => r.id === rowId))) return fail("That row has been deleted.", 404);
  const target: Cell = { pmu, weekOf, rowId, cell };
  return kind === "note" ? saveNote(req, db, target) : addDocument(req, db, target);
}
