// Weekly Tracker API (Cloudflare Worker). Every /api/* call comes here; everything else is the app's built files.
//
//  - Sign-in: one of the four login IDs plus the shared password (the APP_PASSWORD secret). Attempts are rate
//    limited per network before the password is checked, and the error never says which part was wrong.
//  - Sessions: a signed cookie (HMAC with the SESSION_SECRET secret) naming the user, HttpOnly, Secure,
//    SameSite=Strict, valid for 30 days. Nothing is stored for it.
//  - Access: the super admin opens all three PMUs; each PMU login opens only its own. Checked on every call.
//  - Requests that change anything must be same-origin JSON carrying the X-WT header (no cross-site forms).
//  - Sheets: one D1 row per PMU per week. Saves carry a version number, so two people saving at once never
//    overwrite each other: the later save is re-applied on top of the earlier one.

import { applyOp, carryForward, type Section, type Week } from "../src/lib/sheet";
import { createSessionToken, readSessionToken, SESSION_DAYS } from "../src/lib/session";
import { canAccess, findUserId, homePath, isPmuId, PMU_IDS, USERS, type PmuId, type User } from "../src/lib/users";
import { createWeekSchema, formatZodError, loginSchema, patchWeekSchema } from "../src/lib/validation";

interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  RL_AUTH?: RateLimit;
  APP_PASSWORD?: string;
  SESSION_SECRET?: string;
}

const COOKIE = "__Host-wt_session";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });

const fail = (error: string, status: number) => json({ error }, status);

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

async function body(req: Request): Promise<unknown> {
  return req.json().catch(() => null);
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
  sections: JSON.parse(row.data) as Section[],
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

async function getWeek(env: Env, pmu: PmuId, weekOf: string) {
  const row = await env.DB.prepare("SELECT * FROM weeks WHERE pmu = ? AND week_of = ?").bind(pmu, weekOf).first<WeekRow>();
  return row ? toWeek(row) : null;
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

async function overview(env: Env, user: User): Promise<Response> {
  if (user.pmu) return fail("Only the super admin can see the overview.", 403);
  const entries = await Promise.all(
    PMU_IDS.map(async (pmu) => {
      const weeks = await listWeeks(env, pmu);
      return { pmu, weekCount: weeks.length, latest: weeks[0] ? await getWeek(env, pmu, weeks[0]) : null };
    })
  );
  return json({ entries });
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
    content = carryForward(source.sections, source.weekOf, weekOf, Boolean(dropDone));
  }
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO weeks (pmu, week_of, data, version, created_at, updated_at, updated_by) VALUES (?1, ?2, ?3, 1, ?4, ?4, ?5)
     ON CONFLICT (pmu, week_of) DO UPDATE SET data = ?3, version = version + 1, updated_at = ?4, updated_by = ?5`
  )
    .bind(pmu, weekOf, JSON.stringify(content), now, user.name)
    .run();
  return json({ week: await getWeek(env, pmu, weekOf) }, 201);
}

async function patchWeek(req: Request, env: Env, user: User, pmu: PmuId, weekOf: string): Promise<Response> {
  const parsed = patchWeekSchema.safeParse(await body(req));
  if (!parsed.success) return fail(formatZodError(parsed.error), 400);

  for (let attempt = 0; attempt < 6; attempt++) {
    const week = await getWeek(env, pmu, weekOf);
    if (!week) return fail("That week's sheet no longer exists.", 404);
    const sections = parsed.data.ops.reduce(applyOp, week.sections);
    const now = new Date().toISOString();
    const result = await env.DB.prepare(
      "UPDATE weeks SET data = ?, version = version + 1, updated_at = ?, updated_by = ? WHERE pmu = ? AND week_of = ? AND version = ?"
    )
      .bind(JSON.stringify(sections), now, user.name, pmu, weekOf, week.version)
      .run();
    if (result.meta.changes === 1) {
      return json({ week: { ...week, sections, updatedAt: now, updatedBy: user.name, version: week.version + 1 } });
    }
  }
  return fail("Someone else is saving this sheet right now. Try again.", 409);
}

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

  const match = path.match(/^\/api\/pmus\/([a-z-]+)\/weeks(?:\/(\d{4}-\d{2}-\d{2}))?$/);
  if (!match) return fail("Not found", 404);
  const [, pmu, weekOf] = match;
  if (!isPmuId(pmu)) return fail("No such PMU", 404);
  if (!canAccess(user, pmu)) return fail("This login can't open that PMU.", 403);

  if (!weekOf) {
    if (method === "GET") return json({ weeks: await listWeeks(env, pmu) });
    if (method === "POST") return createWeek(req, env, user, pmu);
  } else {
    if (method === "GET") {
      const week = await getWeek(env, pmu, weekOf);
      return week ? json({ week }) : fail("That week's sheet no longer exists.", 404);
    }
    if (method === "PATCH") return patchWeek(req, env, user, pmu, weekOf);
    if (method === "DELETE") {
      const result = await env.DB.prepare("DELETE FROM weeks WHERE pmu = ? AND week_of = ?").bind(pmu, weekOf).run();
      return result.meta.changes ? json({ ok: true }) : fail("That week's sheet no longer exists.", 404);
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
