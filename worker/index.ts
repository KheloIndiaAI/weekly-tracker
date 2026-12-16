// Activity Tracker API (Cloudflare Worker). Every /api/* call comes here; everything else is the app's built files.
//
//  - Sign-in: one of the four login IDs plus the shared password (the APP_PASSWORD secret). Attempts are rate
//    limited per network before the password is checked, and the error never says which part was wrong.
//  - Sessions: a signed cookie (HMAC with the SESSION_SECRET secret) naming the user, HttpOnly, Secure,
//    SameSite=Strict, valid for 30 days. Nothing is stored for it.
//  - Access: the super admin opens and edits all three PMUs and comments on rows; each PMU login opens and edits
//    only its own. Checked on every call.
//  - Requests that change anything must be same-origin JSON carrying the X-WT header (no cross-site forms).
//  - Sheets: one D1 row per PMU per week. Saves carry a version number, so two people saving at once never
//    overwrite each other: the later save is re-applied on top of the earlier one.
//  - Comments column: the super admin's box on each row. Only the super admin writes or deletes there; the PMU
//    reads, and either of them resolves or reopens.
//  - Cell comments and documents (worker/cells.ts): a PMU's own login comments on single cells and attaches files to
//    them. Comments are never sent to the super admin; documents can be opened by anyone who can open the PMU.
//  - Today's priorities: the PMU's own login and the super admin star tasks; only the super admin removes the ones
//    the admin starred. A star ends when the task is done.
//  - Notifications: a new priority, an admin's comment or follow-up note is listed for that PMU until it has seen it.
//    The super admin has none.
//  - Add to the sheet: a PMU's own login can send typed text or audio (read by Groq, with the GROQ_API_KEY secret)
//    and get back rows to add. Nothing is stored here: the rows are added by the browser like any other edit.

import type { Comment } from "../src/lib/comments";
import { mondayOf, todayISO, weekToCarry } from "../src/lib/dates";
import { applyOp, carryForward, cleanSections, isDone, newId, type FillCell, type Section, type Week } from "../src/lib/sheet";
import type { Priority } from "../src/lib/priorities";
import { toNotices, type NoticeKind, type NoticeRecord } from "../src/lib/notifications";
import { EXISTING_ROWS_MAX } from "../src/lib/ai-rows";
import { extractRows, GroqError, transcribeAudio } from "./groq";
import { cellsRoute, removeWeekCells } from "./cells";
import { body, fail, json } from "./http";
import type { Cadence, Followup, FollowupLogEntry } from "../src/lib/tracking";
import { createSessionToken, readSessionToken, SESSION_DAYS } from "../src/lib/session";
import { ADMIN_COMMENT_NAME, canAccess, canEdit, findUserId, homePath, isOwnLogin, isPmuId, PMU_IDS, PMUS, USERS, type PmuId, type User } from "../src/lib/users";
import {
  rowCommentSchema,
  createWeekSchema,
  extractSchema,
  followupDoneSchema,
  followupSchema,
  formatZodError,
  loginSchema,
  resolveCommentsSchema,
  patchWeekSchema,
  seenNotificationsSchema,
  dismissNotificationsSchema,
} from "../src/lib/validation";

interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  RL_AUTH?: RateLimit;
  APP_PASSWORD?: string;
  SESSION_SECRET?: string;
  GROQ_API_KEY?: string;
  /** Local testing only: a stand-in for Groq. Never set in production. */
  GROQ_BASE_URL?: string;
}

const COOKIE = "__Host-wt_session";

function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.get("Cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return undefined;
}

const secretOf = (env: Env) => env.SESSION_SECRET || env.APP_PASSWORD || null;

async function currentUser(req: Request, env: Env): Promise<User | null> {
  const secret = secretOf(env);
  if (!secret) return null;
  const id = await readSessionToken(readCookie(req, COOKIE), secret);
  return id ? USERS[id] : null;
}

function timingSafeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

// ---------- Storage ----------

interface WeekRow {
  pmu: string;
  week_of: string;
  data: string;
  version: number;
  created_at: string;
  updated_at: string;
  updated_by: string;
}

const toWeek = (row: WeekRow): Week & { version: number } => ({
  pmu: row.pmu as PmuId,
  weekOf: row.week_of,
  sections: cleanSections(JSON.parse(row.data) as Section[]),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  updatedBy: row.updated_by,
  version: row.version,
});

async function listWeeks(env: Env, pmu: PmuId): Promise<string[]> {
  const { results } = await env.DB.prepare("SELECT week_of FROM weeks WHERE pmu = ? ORDER BY week_of DESC")
    .bind(pmu)
    .all<{ week_of: string }>();
  return results.map((r) => r.week_of);
}

const markRolledOver = (env: Env, pmu: PmuId, monday: string) =>
  env.DB.prepare("INSERT OR IGNORE INTO week_rollovers (pmu, week_of) VALUES (?, ?)").bind(pmu, monday);

/**
 * The first time a PMU's sheets are opened in a new week, that week's sheet is made from the latest one, rows and all.
 * It happens once per week, so a sheet deleted afterwards stays deleted. Never stops the request that triggered it.
 */
async function rollOver(env: Env, pmu: PmuId): Promise<void> {
  try {
    const today = todayISO();
    const from = weekToCarry(await listWeeks(env, pmu), today);
    if (!from) return;
    const monday = mondayOf(today);
    const done = await env.DB.prepare("SELECT 1 FROM week_rollovers WHERE pmu = ? AND week_of = ?").bind(pmu, monday).first();
    const source = done ? null : await getWeek(env, pmu, from);
    if (!source) return;
    const now = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT OR IGNORE INTO weeks (pmu, week_of, data, version, created_at, updated_at, updated_by) VALUES (?1, ?2, ?3, 1, ?4, ?4, ?5)"
      ).bind(pmu, monday, JSON.stringify(carryForward(source.sections, false)), now, "Weekly carry-over"),
      markRolledOver(env, pmu, monday),
    ]);
  } catch (err) {
    // Until the week_rollovers table exists (the database update hasn't been applied), everything else still works.
    console.error("[rollover] could not start the new week:", err);
  }
}

async function getWeek(env: Env, pmu: PmuId, weekOf: string) {
  const row = await env.DB.prepare("SELECT * FROM weeks WHERE pmu = ? AND week_of = ?").bind(pmu, weekOf).first<WeekRow>();
  return row ? toWeek(row) : null;
}

interface CommentRow {
  id: string;
  row_id: string;
  body: string;
  created_at: string;
  resolved_at: string | null;
  resolved_by: string | null;
}

const toComment = (row: CommentRow): Comment => ({
  id: row.id,
  rowId: row.row_id,
  body: row.body,
  author: ADMIN_COMMENT_NAME,
  createdAt: row.created_at,
  resolvedAt: row.resolved_at,
  resolvedBy: row.resolved_by === USERS.admin.name ? ADMIN_COMMENT_NAME : row.resolved_by,
});

// The Comments column is the super admin's. Comments that PMU logins wrote there earlier stay stored but are not shown.
async function listComments(env: Env, pmu: PmuId, weekOf: string): Promise<Comment[]> {
  const { results } = await env.DB.prepare("SELECT * FROM comments WHERE pmu = ? AND week_of = ? AND author_id = ? ORDER BY created_at")
    .bind(pmu, weekOf, USERS.admin.id)
    .all<CommentRow>();
  return results.map(toComment);
}

interface PriorityRow {
  pmu: string;
  row_id: string;
  marked_by: string;
}

async function listPriorities(env: Env, pmu?: PmuId): Promise<PriorityRow[]> {
  try {
    const query = env.DB.prepare(`SELECT pmu, row_id, marked_by FROM priorities${pmu ? " WHERE pmu = ?" : ""}`);
    const { results } = await (pmu ? query.bind(pmu) : query).all<PriorityRow>();
    return results;
  } catch (err) {
    // Until the priorities table exists (the database update hasn't been applied), everything else still works.
    console.error("[priorities] could not read:", err);
    return [];
  }
}

const isAdminStar = (row: { marked_by: string }) => row.marked_by === USERS.admin.id;

const toPriority = (row: PriorityRow): Priority => ({ pmu: row.pmu as PmuId, rowId: row.row_id, byAdmin: isAdminStar(row) });

/** Takes the star off tasks that have just been marked done. Never stops the save that finished them. */
async function dropFinishedPriorities(env: Env, pmu: PmuId, weekOf: string, sections: Section[], touched: Set<string>): Promise<void> {
  const done = sections.flatMap((s) => s.rows).filter((row) => touched.has(row.id) && isDone(row));
  if (done.length === 0) return;
  try {
    if ((await listWeeks(env, pmu))[0] !== weekOf) return;
    await env.DB.batch(done.map((row) => env.DB.prepare("DELETE FROM priorities WHERE pmu = ? AND row_id = ?").bind(pmu, row.id)));
    for (const row of done) await dropNotices(env, "pmu = ? AND row_id = ? AND kind = 'priority'", pmu, row.id);
  } catch (err) {
    console.error("[priorities] could not remove finished tasks:", err);
  }
}

// Notifications are extra: failing to write one never stops the admin's action that caused it.
async function notify(
  env: Env,
  notice: { pmu: PmuId; kind: NoticeKind; rowId: string; weekOf?: string; sourceId?: string; body?: string }
): Promise<void> {
  try {
    await env.DB.prepare("INSERT INTO notifications (id, pmu, kind, row_id, week_of, source_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(newId(), notice.pmu, notice.kind, notice.rowId, notice.weekOf ?? null, notice.sourceId ?? null, notice.body ?? "", new Date().toISOString())
      .run();
  } catch (err) {
    console.error("[notifications] could not add:", err);
  }
}

/** Removes notifications about something that no longer applies. `where` is fixed text from this file, never input. */
async function dropNotices(env: Env, where: string, ...values: string[]): Promise<void> {
  try {
    await env.DB.prepare(`DELETE FROM notifications WHERE ${where}`).bind(...values).run();
  } catch (err) {
    console.error("[notifications] could not remove:", err);
  }
}

interface NoticeRow {
  seen_at: string | null;
  id: string;
  pmu: string;
  kind: string;
  row_id: string;
  week_of: string | null;
  cell: string | null;
  body: string;
  created_at: string;
}

const toNoticeRecord = (row: NoticeRow): NoticeRecord => ({
  seen: row.seen_at !== null,
  id: row.id,
  pmu: row.pmu as PmuId,
  kind: row.kind as NoticeKind,
  rowId: row.row_id,
  weekOf: row.week_of,
  cell: row.cell as FillCell | null,
  body: row.body,
  createdAt: row.created_at,
});

/** Adds each record's task from its PMU's sheets. */
async function describeNotices(env: Env, pmu: PmuId, records: NoticeRecord[]) {
  const [latest] = await listWeeks(env, pmu);
  const wanted = new Set([latest, ...records.flatMap((r) => (r.kind === "comment" && r.weekOf ? [r.weekOf] : []))]);
  const weeks = await Promise.all([...wanted].filter(Boolean).map((weekOf) => getWeek(env, pmu, weekOf)));
  return toNotices(records, weeks.filter((week) => week !== null));
}

/** A PMU's notifications that haven't been dismissed, and the record that some have now been seen or dismissed. */
async function notificationRoute(req: Request, env: Env, pmu: PmuId, action: string | undefined): Promise<Response> {
  // Fixed text, never input. Rows once addressed to the super admin (audience 'admin') are not the PMU's.
  const mine = "audience = 'pmu' AND pmu = ?";
  const owner = [pmu];
  if (!action) {
    if (req.method !== "GET") return fail("Method not allowed", 405);
    let records: NoticeRecord[] = [];
    try {
      const { results } = await env.DB.prepare(`SELECT * FROM notifications WHERE ${mine} AND dismissed_at IS NULL ORDER BY created_at DESC LIMIT 50`)
        .bind(...owner)
        .all<NoticeRow>();
      records = results.map(toNoticeRecord);
    } catch (err) {
      // Until the notifications table exists, the bell is simply empty.
      console.error("[notifications] could not read:", err);
    }
    return json({ notices: records.length ? await describeNotices(env, pmu, records) : [] });
  }
  if (req.method !== "POST") return fail("Method not allowed", 405);
  const parsed = (action === "seen" ? seenNotificationsSchema : dismissNotificationsSchema).safeParse(await body(req));
  if (!parsed.success) return fail(formatZodError(parsed.error), 400);
  const now = new Date().toISOString();
  const column = action === "seen" ? "seen_at" : "dismissed_at";
  const mark = (where: string, value: string) =>
    env.DB.prepare(`UPDATE notifications SET ${column} = ? WHERE ${where} AND ${column} IS NULL AND ${mine}`).bind(now, value, ...owner);
  // "Clear all" stops at the newest one on screen, so one that has just arrived isn't lost unread.
  await env.DB.batch("upTo" in parsed.data ? [mark("created_at <= ?", parsed.data.upTo)] : parsed.data.ids.map((id) => mark("id = ?", id)));
  return json({ ok: true });
}

// ---------- Routes ----------

async function login(req: Request, env: Env): Promise<Response> {
  if (env.RL_AUTH) {
    const { success } = await env.RL_AUTH.limit({ key: req.headers.get("CF-Connecting-IP") ?? "local" });
    if (!success) return fail("Too many attempts. Wait a minute and try again.", 429);
  }
  const secret = secretOf(env);
  if (!env.APP_PASSWORD || !secret) return fail("Sign-in isn't set up yet (the APP_PASSWORD secret is missing).", 500);
  const parsed = loginSchema.safeParse(await body(req));
  if (!parsed.success) return fail("Enter your login ID and password.", 400);
  const id = findUserId(parsed.data.user);
  const passwordOk = timingSafeEqual(parsed.data.password, env.APP_PASSWORD);
  if (!id || !passwordOk) return fail("That login ID or password isn't right.", 401);

  const user = USERS[id];
  const token = await createSessionToken(id, secret);
  return json({ user, home: homePath(user) }, 200, {
    "Set-Cookie": `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}`,
  });
}

const logout = () => json({ ok: true }, 200, { "Set-Cookie": `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0` });

interface FollowupRow {
  pmu: string;
  row_id: string;
  cadence: string | null;
  next_on: string | null;
  note: string;
  last_at: string | null;
  last_by: string | null;
}

const toFollowup = (row: FollowupRow): Followup => ({
  pmu: row.pmu as PmuId,
  rowId: row.row_id,
  cadence: row.cadence as Cadence | null,
  nextOn: row.next_on,
  note: row.note,
  lastAt: row.last_at,
  lastBy: row.last_by,
});

async function listFollowups(env: Env): Promise<Followup[]> {
  try {
    const { results } = await env.DB.prepare("SELECT * FROM followups").all<FollowupRow>();
    return results.map(toFollowup);
  } catch (err) {
    // Until the follow-ups table exists (the database update hasn't been applied), the dashboard still opens.
    console.error("[followups] could not read:", err);
    return [];
  }
}

async function overview(env: Env, user: User): Promise<Response> {
  if (user.pmu) return fail("Only the super admin can see the overview.", 403);
  const entries = await Promise.all(
    PMU_IDS.map(async (pmu) => {
      await rollOver(env, pmu);
      const weeks = await listWeeks(env, pmu);
      return { pmu, weekCount: weeks.length, latest: weeks[0] ? await getWeek(env, pmu, weeks[0]) : null };
    })
  );
  const priorities = (await listPriorities(env)).map(toPriority);
  return json({ entries, followups: await listFollowups(env), priorities });
}

async function createWeek(req: Request, env: Env, user: User, pmu: PmuId): Promise<Response> {
  const parsed = createWeekSchema.safeParse(await body(req));
  if (!parsed.success) return fail(formatZodError(parsed.error), 400);
  const { weekOf, copyFrom, dropDone, sections, replace } = parsed.data;

  const existing = await getWeek(env, pmu, weekOf);
  if (existing && !replace) return fail("A sheet for that week already exists.", 409);
  let content: Section[] = sections ?? [];
  if (!sections && copyFrom) {
    const source = await getWeek(env, pmu, copyFrom);
    if (!source) return fail("The week to copy from no longer exists.", 404);
    content = carryForward(source.sections, Boolean(dropDone));
  }
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO weeks (pmu, week_of, data, version, created_at, updated_at, updated_by) VALUES (?1, ?2, ?3, 1, ?4, ?4, ?5)
     ON CONFLICT (pmu, week_of) DO UPDATE SET data = ?3, version = version + 1, updated_at = ?4, updated_by = ?5`
  )
    .bind(pmu, weekOf, JSON.stringify(content), now, user.name)
    .run();
  // A replaced sheet has new rows, so comments and documents on the old ones have nothing left to point at.
  if (existing) {
    await env.DB.prepare("DELETE FROM comments WHERE pmu = ? AND week_of = ?").bind(pmu, weekOf).run();
    await removeWeekCells(env.DB, pmu, weekOf);
    await dropNotices(env, "pmu = ? AND week_of = ?", pmu, weekOf);
  }
  return json({ week: await getWeek(env, pmu, weekOf) }, 201);
}

async function patchWeek(req: Request, env: Env, user: User, pmu: PmuId, weekOf: string): Promise<Response> {
  const parsed = patchWeekSchema.safeParse(await body(req));
  if (!parsed.success) return fail(formatZodError(parsed.error), 400);

  for (let attempt = 0; attempt < 6; attempt++) {
    const week = await getWeek(env, pmu, weekOf);
    if (!week) return fail("That week's sheet no longer exists.", 404);
    const now = new Date().toISOString();
    // Changing only the lettering is not an update to the task.
    // Rows the PMU added or changed are stamped with the time, so the admin can see what moved and what has gone quiet.
    const touched = new Set(parsed.data.ops.flatMap((op) => (op.type === "addRow" ? [op.row.id] : op.type === "updateRow" && Object.keys(op.patch).some((key) => key !== "formats") ? [op.rowId] : [])));
    const sections = parsed.data.ops
      .reduce(applyOp, week.sections)
      .map((section) => ({ ...section, rows: section.rows.map((row) => (touched.has(row.id) ? { ...row, updatedAt: now } : row)) }));
    const result = await env.DB.prepare(
      "UPDATE weeks SET data = ?, version = version + 1, updated_at = ?, updated_by = ? WHERE pmu = ? AND week_of = ? AND version = ?"
    )
      .bind(JSON.stringify(sections), now, user.name, pmu, weekOf, week.version)
      .run();
    if (result.meta.changes === 1) {
      await dropFinishedPriorities(env, pmu, weekOf, sections, touched);
      return json({ week: { ...week, sections, updatedAt: now, updatedBy: user.name, version: week.version + 1 } });
    }
  }
  return fail("Someone else is saving this sheet right now. Try again.", 409);
}

/**
 * What the super admin has written in a row's box. The text replaces the row's open comment, or takes it
 * away when empty; resolved ones are left as they are. Returns the row's comments as they now stand.
 */
async function saveRowComment(req: Request, env: Env, user: User, pmu: PmuId, weekOf: string, rowId: string): Promise<Response> {
  const parsed = rowCommentSchema.safeParse(await body(req));
  if (!parsed.success) return fail(formatZodError(parsed.error), 400);
  const week = await getWeek(env, pmu, weekOf);
  if (!week) return fail("That week's sheet no longer exists.", 404);
  if (!week.sections.some((s) => s.rows.some((r) => r.id === rowId))) return fail("That row has been deleted.", 404);

  const rowComments = async () => (await listComments(env, pmu, weekOf)).filter((c) => c.rowId === rowId);
  const open = (await rowComments()).filter((c) => !c.resolvedAt);
  const text = parsed.data.body;
  if (text === open.map((c) => c.body).join("\n\n")) return json({ comments: await rowComments() });

  for (const old of open) {
    await env.DB.prepare("DELETE FROM comments WHERE id = ?").bind(old.id).run();
    await dropNotices(env, "source_id = ?", old.id);
  }
  if (text) {
    const id = newId();
    await env.DB.prepare("INSERT INTO comments (id, pmu, week_of, row_id, body, author_id, author, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(id, pmu, weekOf, rowId, text, user.id, user.name, new Date().toISOString())
      .run();
    await notify(env, { pmu, kind: "comment", rowId, weekOf, sourceId: id, body: text });
  }
  return json({ comments: await rowComments() });
}

async function deleteComment(env: Env, pmu: PmuId, id: string): Promise<Response> {
  const result = await env.DB.prepare("DELETE FROM comments WHERE id = ? AND pmu = ? AND author_id = ?").bind(id, pmu, USERS.admin.id).run();
  if (!result.meta.changes) return fail("That comment has been deleted.", 404);
  await dropNotices(env, "source_id = ?", id);
  return json({ ok: true });
}

async function resolveComments(req: Request, env: Env, user: User, pmu: PmuId): Promise<Response> {
  const parsed = resolveCommentsSchema.safeParse(await body(req));
  if (!parsed.success) return fail(formatZodError(parsed.error), 400);
  const { ids, resolved } = parsed.data;
  const [resolvedAt, resolvedBy] = resolved ? [new Date().toISOString(), user.name] : [null, null];
  const { results } = await env.DB.prepare(
    "UPDATE comments SET resolved_at = ?, resolved_by = ? WHERE pmu = ? AND author_id = ? AND id IN (SELECT value FROM json_each(?)) RETURNING *"
  )
    .bind(resolvedAt, resolvedBy, pmu, USERS.admin.id, JSON.stringify(ids))
    .all<CommentRow>();
  if (results.length === 0) return fail("Those comments have been deleted.", 404);
  return json({ comments: results.map(toComment) });
}

const groq = (env: Env) => ({ key: env.GROQ_API_KEY, base: env.GROQ_BASE_URL });
const AUDIO_MAX_BYTES = 24 * 1024 * 1024;

async function transcribe(req: Request, env: Env): Promise<Response> {
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("No audio was received. Try again.", 400);
  if (file.size > AUDIO_MAX_BYTES) return fail("That audio is too large to send in one piece.", 413);
  try {
    return json({ transcript: await transcribeAudio(groq(env), file, file.name || "recording.webm") });
  } catch (err) {
    console.error("[transcribe] failed:", err);
    return fail(err instanceof GroqError ? err.message : "Transcription didn't work. Try again in a moment.", 502);
  }
}

async function extract(req: Request, env: Env, pmu: PmuId, weekOf: string): Promise<Response> {
  const parsed = extractSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(formatZodError(parsed.error), 400);
  const week = await getWeek(env, pmu, weekOf);
  if (!week) return fail("That week's sheet no longer exists.", 404);
  try {
    // Every existing row is shown to the model with a short reference, so a note can update it.
    const existing = week.sections
      .flatMap((s) => s.rows.map((r) => ({ id: r.id, group: s.component, component: r.component, task: r.task, responsibility: r.responsibility, status: r.status, nextSteps: r.nextSteps })))
      .slice(0, EXISTING_ROWS_MAX)
      .map((r, index) => ({ ...r, ref: `R${index + 1}` }));
    const result = await extractRows(
      groq(env),
      PMUS[pmu].layout,
      parsed.data.text,
      todayISO(),
      week.sections.map((s) => s.component).filter(Boolean),
      existing
    );
    return json(result);
  } catch (err) {
    console.error("[extract] failed:", err);
    return fail(err instanceof GroqError ? err.message : "Reading the note didn't work. Try again in a moment.", 502);
  }
}

/** Whether the row is on the PMU's latest sheet, so follow-ups are only kept for real items. */
async function rowExists(env: Env, pmu: PmuId, rowId: string): Promise<boolean> {
  const weeks = await listWeeks(env, pmu);
  for (const weekOf of weeks.slice(0, 3)) {
    const week = await getWeek(env, pmu, weekOf);
    if (week?.sections.some((s) => s.rows.some((r) => r.id === rowId))) return true;
  }
  return false;
}

/** Tells the PMU about a follow-up note, replacing an earlier one on the item that it hasn't seen. */
async function notifyNote(env: Env, pmu: PmuId, rowId: string, note: string): Promise<void> {
  await dropNotices(env, "pmu = ? AND row_id = ? AND kind = 'followup'", pmu, rowId);
  if (note) await notify(env, { pmu, kind: "followup", rowId, body: note });
}

/** The super admin's follow-up settings and log for one item. */
async function followupRoute(req: Request, env: Env, pmu: PmuId, rowId: string, action: string | undefined, user: User): Promise<Response> {
  const now = new Date().toISOString();
  const current = await env.DB.prepare("SELECT * FROM followups WHERE pmu = ? AND row_id = ?").bind(pmu, rowId).first<FollowupRow>();

  if (req.method === "GET" && action === "log") {
    const { results } = await env.DB.prepare("SELECT id, at, by_name, note FROM followup_log WHERE pmu = ? AND row_id = ? ORDER BY at DESC LIMIT 30")
      .bind(pmu, rowId)
      .all<{ id: string; at: string; by_name: string; note: string }>();
    const log: FollowupLogEntry[] = results.map((r) => ({ id: r.id, at: r.at, by: r.by_name, note: r.note }));
    return json({ log });
  }
  if (req.method !== "PUT" && req.method !== "POST") return fail("Method not allowed", 405);
  if (!(await rowExists(env, pmu, rowId))) return fail("That item is no longer on the sheet.", 404);

  if (req.method === "PUT" && !action) {
    const parsed = followupSchema.safeParse(await body(req));
    if (!parsed.success) return fail(formatZodError(parsed.error), 400);
    const next = {
      cadence: parsed.data.cadence === undefined ? (current?.cadence ?? null) : parsed.data.cadence,
      next_on: parsed.data.nextOn === undefined ? (current?.next_on ?? null) : parsed.data.nextOn,
      note: parsed.data.note ?? current?.note ?? "",
    };
    await env.DB.prepare(
      `INSERT INTO followups (pmu, row_id, cadence, next_on, note, last_at, last_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
       ON CONFLICT (pmu, row_id) DO UPDATE SET cadence = ?3, next_on = ?4, note = ?5, updated_at = ?8`
    )
      .bind(pmu, rowId, next.cadence, next.next_on, next.note, current?.last_at ?? null, current?.last_by ?? null, now)
      .run();
    if (parsed.data.note !== undefined && parsed.data.note !== (current?.note ?? "")) await notifyNote(env, pmu, rowId, parsed.data.note);
    const saved = await env.DB.prepare("SELECT * FROM followups WHERE pmu = ? AND row_id = ?").bind(pmu, rowId).first<FollowupRow>();
    return json({ followup: toFollowup(saved!) });
  }

  if (req.method === "POST" && action === "done") {
    const parsed = followupDoneSchema.safeParse(await body(req));
    if (!parsed.success) return fail(formatZodError(parsed.error), 400);
    const nextOn = parsed.data.nextOn === undefined ? (current?.next_on ?? null) : parsed.data.nextOn;
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO followups (pmu, row_id, cadence, next_on, note, last_at, last_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?6)
         ON CONFLICT (pmu, row_id) DO UPDATE SET next_on = ?4, note = ?5, last_at = ?6, last_by = ?7, updated_at = ?6`
      ).bind(pmu, rowId, current?.cadence ?? null, nextOn, parsed.data.note || current?.note || "", now, user.name),
      env.DB.prepare("INSERT INTO followup_log (id, pmu, row_id, at, by_name, note) VALUES (?, ?, ?, ?, ?, ?)").bind(newId(), pmu, rowId, now, user.name, parsed.data.note),
    ]);
    if (parsed.data.note) await notifyNote(env, pmu, rowId, parsed.data.note);
    const saved = await env.DB.prepare("SELECT * FROM followups WHERE pmu = ? AND row_id = ?").bind(pmu, rowId).first<FollowupRow>();
    return json({ followup: toFollowup(saved!) });
  }
  return fail("Not found", 404);
}

/**
 * Stars or unstars a task on a PMU's latest sheet, for the PMU's own login or the super admin. The super admin's
 * stars come off only for the super admin, and only they notify the PMU.
 */
async function priorityRoute(req: Request, env: Env, user: User, pmu: PmuId, rowId: string): Promise<Response> {
  if (req.method === "DELETE") {
    const current = await env.DB.prepare("SELECT marked_by FROM priorities WHERE pmu = ? AND row_id = ?").bind(pmu, rowId).first<{ marked_by: string }>();
    if (user.pmu && current && isAdminStar(current)) return fail("The super admin marked this priority, so only the super admin can remove it.", 403);
    await env.DB.prepare("DELETE FROM priorities WHERE pmu = ? AND row_id = ?").bind(pmu, rowId).run();
    await dropNotices(env, "pmu = ? AND row_id = ? AND kind = 'priority'", pmu, rowId);
    return json({ ok: true });
  }
  if (req.method !== "PUT") return fail("Method not allowed", 405);
  const [latest] = await listWeeks(env, pmu);
  const week = latest ? await getWeek(env, pmu, latest) : null;
  const row = week?.sections.flatMap((s) => s.rows).find((r) => r.id === rowId);
  if (!row) return fail("That item is no longer on the sheet.", 404);
  if (isDone(row)) return fail("That task is already done.", 409);
  const added = await env.DB.prepare(
    "INSERT INTO priorities (pmu, row_id, marked_at, marked_by) VALUES (?, ?, ?, ?) ON CONFLICT (pmu, row_id) DO NOTHING"
  )
    .bind(pmu, rowId, new Date().toISOString(), user.id)
    .run();
  if (added.meta.changes && !user.pmu) await notify(env, { pmu, kind: "priority", rowId });
  return json({ ok: true });
}

const READ_ONLY = "Only the PMU's own login and the super admin can edit this sheet.";
const ADMIN_COMMENTS_ONLY = "Only the super admin writes in the Comments column.";

async function api(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname;
  const method = req.method;

  if (method !== "GET" && method !== "HEAD") {
    const origin = req.headers.get("Origin");
    if (req.headers.get("X-WT") !== "1" || (origin && origin !== url.origin)) return fail("Request blocked", 403);
  }

  if (path === "/api/login" && method === "POST") return login(req, env);
  if (path === "/api/logout" && method === "POST") return logout();

  const user = await currentUser(req, env);
  if (!user) return fail("Not signed in", 401);

  if (path === "/api/me" && method === "GET") return json({ user, home: homePath(user) });
  if (path === "/api/overview" && method === "GET") return overview(env, user);

  const followMatch = path.match(/^\/api\/admin\/followups\/([a-z-]+)\/([A-Za-z0-9_-]{1,64})(?:\/(log|done))?$/);
  if (followMatch) {
    const [, pmu, rowId, action] = followMatch;
    if (user.pmu) return fail("Only the super admin can track follow-ups.", 403);
    if (!isPmuId(pmu)) return fail("No such PMU", 404);
    return followupRoute(req, env, pmu, rowId, action, user);
  }

  const starsMatch = path.match(/^\/api\/pmus\/([a-z-]+)\/priorities(?:\/([A-Za-z0-9_-]{1,64}))?$/);
  if (starsMatch) {
    const [, pmu, rowId] = starsMatch;
    if (!isPmuId(pmu)) return fail("No such PMU", 404);
    if (!canAccess(user, pmu)) return fail("This login can't open that PMU.", 403);
    if (rowId) return priorityRoute(req, env, user, pmu, rowId);
    if (method !== "GET") return fail("Method not allowed", 405);
    const stars = await listPriorities(env, pmu);
    return json({ rowIds: stars.map((p) => p.row_id), adminRowIds: stars.filter(isAdminStar).map((p) => p.row_id) });
  }

  const noticeMatch = path.match(/^\/api\/pmus\/([a-z-]+)\/notifications(?:\/(seen|dismiss))?$/);
  if (noticeMatch) {
    const [, pmu, action] = noticeMatch;
    if (!isPmuId(pmu)) return fail("No such PMU", 404);
    // Notifications are the PMU's own. The super admin has none, and can't clear these.
    if (!isOwnLogin(user, pmu)) return fail("Only the PMU's own login has these notifications.", 403);
    return notificationRoute(req, env, pmu, action);
  }

  const commentMatch = path.match(/^\/api\/pmus\/([a-z-]+)\/comments(?:\/([A-Za-z0-9_-]{1,64}))?$/);
  if (commentMatch) {
    const [, pmu, id] = commentMatch;
    if (!isPmuId(pmu)) return fail("No such PMU", 404);
    if (!canAccess(user, pmu)) return fail("This login can't open that PMU.", 403);
    if (!id && method === "PATCH") return resolveComments(req, env, user, pmu);
    if (id && method === "DELETE") return user.pmu ? fail(ADMIN_COMMENTS_ONLY, 403) : deleteComment(env, pmu, id);
    return fail("Method not allowed", 405);
  }

  // A PMU sees how the admin follows up its own items: the dates, how often, and the notes. Not who wrote them.
  const datesMatch = path.match(/^\/api\/pmus\/([a-z-]+)\/followups$/);
  if (datesMatch) {
    const [, datesPmu] = datesMatch;
    if (!isPmuId(datesPmu)) return fail("No such PMU", 404);
    if (!canAccess(user, datesPmu)) return fail("This login can't open that PMU.", 403);
    if (method !== "GET") return fail("Method not allowed", 405);
    // Earlier follow-ups that came with a note, newest first, a few per item.
    const history = new Map<string, { at: string; note: string }[]>();
    try {
      const { results } = await env.DB.prepare("SELECT row_id, at, note FROM followup_log WHERE pmu = ? AND note != '' ORDER BY at DESC LIMIT 500")
        .bind(datesPmu)
        .all<{ row_id: string; at: string; note: string }>();
      for (const r of results) {
        const list = history.get(r.row_id) ?? [];
        if (list.length < 5) history.set(r.row_id, [...list, { at: r.at, note: r.note }]);
      }
    } catch (err) {
      console.error("[followups] could not read the log:", err);
    }
    const dates = (await listFollowups(env))
      .filter((f) => f.pmu === datesPmu)
      .map(({ rowId, cadence, nextOn, lastAt, note }) => ({ rowId, cadence, nextOn, lastAt, note, history: history.get(rowId) ?? [] }));
    return json({ dates });
  }

  const aiMatch = path.match(/^\/api\/pmus\/([a-z-]+)\/(?:(transcribe)|weeks\/(\d{4}-\d{2}-\d{2})\/extract)$/);
  if (aiMatch) {
    const [, aiPmu, isTranscribe, aiWeek] = aiMatch;
    if (!isPmuId(aiPmu)) return fail("No such PMU", 404);
    if (method !== "POST") return fail("Method not allowed", 405);
    if (!canEdit(user, aiPmu)) return fail(READ_ONLY, 403);
    return isTranscribe ? transcribe(req, env) : extract(req, env, aiPmu, aiWeek);
  }

  const cells = await cellsRoute(req, env.DB, user, path, async (cellPmu, cellWeek) => (await getWeek(env, cellPmu, cellWeek))?.sections ?? null);
  if (cells) return cells;

  const match = path.match(/^\/api\/pmus\/([a-z-]+)\/weeks(?:\/(\d{4}-\d{2}-\d{2})(\/comments(?:\/([A-Za-z0-9_-]{1,64}))?)?)?$/);
  if (!match) return fail("Not found", 404);
  const [, pmu, weekOf, comments, commentRow] = match;
  if (!isPmuId(pmu)) return fail("No such PMU", 404);
  if (!canAccess(user, pmu)) return fail("This login can't open that PMU.", 403);

  if (weekOf && comments) {
    if (method === "GET" && !commentRow) return json({ comments: await listComments(env, pmu, weekOf) });
    if (method === "PUT" && commentRow) {
      return user.pmu ? fail(ADMIN_COMMENTS_ONLY, 403) : saveRowComment(req, env, user, pmu, weekOf, commentRow);
    }
    return fail("Method not allowed", 405);
  }
  if (method !== "GET" && !canEdit(user, pmu)) return fail(READ_ONLY, 403);

  if (!weekOf) {
    if (method === "GET") {
      await rollOver(env, pmu);
      return json({ weeks: await listWeeks(env, pmu) });
    }
    if (method === "POST") return createWeek(req, env, user, pmu);
  } else {
    if (method === "GET") {
      const week = await getWeek(env, pmu, weekOf);
      return week ? json({ week }) : fail("That week's sheet no longer exists.", 404);
    }
    if (method === "PATCH") return patchWeek(req, env, user, pmu, weekOf);
    if (method === "DELETE") {
      const result = await env.DB.prepare("DELETE FROM weeks WHERE pmu = ? AND week_of = ?").bind(pmu, weekOf).run();
      if (!result.meta.changes) return fail("That week's sheet no longer exists.", 404);
      await env.DB.prepare("DELETE FROM comments WHERE pmu = ? AND week_of = ?").bind(pmu, weekOf).run();
      await removeWeekCells(env.DB, pmu, weekOf);
      await dropNotices(env, "pmu = ? AND week_of = ?", pmu, weekOf);
      // Deleting this week's sheet must not bring back an automatic copy of last week's.
      await markRolledOver(env, pmu, mondayOf(weekOf))
        .run()
        .catch((err) => console.error("[rollover] could not record the deleted week:", err));
      return json({ ok: true });
    }
  }
  return fail("Method not allowed", 405);
}

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await api(req, env, url);
      } catch (err) {
        console.error(err);
        return fail("Something went wrong on the server. Try again.", 500);
      }
    }
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
