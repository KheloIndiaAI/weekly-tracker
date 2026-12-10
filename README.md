# Weekly Tracker

A weekly priority tracker for three PMUs — **SGM**, **NSDF** and **Khelo India** — that looks and prints like their Excel sheets and edits like a doc.

- **Khelo India** uses the action-tracker layout: components as merged cells, priority colours, expected completion worked out from the week date (`week date + days − 1`, as in the Excel formula).
- **SGM** and **NSDF** use the priority-activity-list layout: group bands across the sheet, a component per row, status and next step.
- Tap a row to edit it in a side panel (desktop) or bottom sheet (phone). Changes save as you go, with undo for deletes.
- Formatting: whole-row colour, single-cell colour, bold words, and red/blue/bold task text — all kept on Excel import and export.
- Each week is its own sheet. Start a new week by carrying rows over (optionally leaving out finished ones).
- Import `.xlsx`, download `.xlsx`, or print / save as PDF (A4 landscape).
- **Installable app (PWA)**: opens full screen from the home screen or desktop. The install prompt is shown one time only (Chrome, Edge, Android; iPhone gets Share → Add to Home Screen instructions) and never once installed. The service worker (`public/sw.js`) keeps only the app's own files, never sheet data. Icons come from `node scripts/make-icons.mjs`.
- **Admin tracking** (super admin only): the Overview has three pages. *Dashboard* shows today's counts, what the PMUs just changed, and every section at a glance. *Follow-ups* is the daily and weekly list of what to chase: critical, overdue or soon-due items are daily, the rest weekly (or set per item). "Followed up" logs it with a note and moves the item to its next date. *Sections* gives every section of every PMU its own tab with each item's timeline, last update and follow-up. Rows are stamped when a PMU saves them, so quiet items show "No update for N days". Follow-ups live in their own D1 tables (migration `0003`), apart from the PMUs' sheets. Each PMU also has a *How admin sees it* tab (`/<pmu>/admin-view`): its own sections laid out the way the admin's Sections page shows them, built from its own sheet, with the admin's follow-up dates (last and next, and how often) and the notes the admin wrote on its own items, including earlier ones (`GET /api/pmus/:pmu/followups`). It never shows who wrote a note, and the follow-up controls stay admin-only. The admin's follow-up panel says that the notes are visible to the PMU.
- **Add from note**: type or paste a note, record audio, or drop an audio file, and the AI adds new rows (new groups included) and updates the status, next steps (and on the tracker owner, priority, date) of rows already on the sheet. Undo takes it all back. Needs the `GROQ_API_KEY` secret; audio and text go to Groq and recordings aren't kept.

## Users

One super admin sees all three PMUs and an overview; each PMU login sees only its own PMU. Login IDs are defined in `src/lib/users.ts`. All logins share one password, held as a Cloudflare secret — never in this repository.

## Stack

Cloudflare Worker (`worker/index.ts`) for `/api/*` and sign-in, D1 for the sheets (one row per PMU per week), and a Vite + React app served as static assets by the same Worker.

## Develop

```sh
npm install
# .dev.vars (not committed):
#   APP_PASSWORD=...
#   SESSION_SECRET=<64 random hex characters>
#   GROQ_API_KEY=...     (only for "Add from note")
npm run db:migrate:local
npm run dev          # Vite on :5173, Worker + local D1 on :8787
npm run check        # type-check and tests
```

## Deploy

Every push to `main` deploys automatically through GitHub Actions (`.github/workflows/deploy.yml`): tests, build, `wrangler deploy`. It uses two repository secrets: `CLOUDFLARE_API_TOKEN` (a token that can deploy only this Worker) and `CLOUDFLARE_ACCOUNT_ID`.

Database schema changes are applied by hand (`npm run db:migrate:remote`) before pushing code that needs them. First-time setup:

```sh
npx wrangler secret put APP_PASSWORD
npx wrangler secret put SESSION_SECRET
npx wrangler secret put GROQ_API_KEY      # for "Add from note"
npm run db:migrate:remote
npm run deploy
```

The PMUs' sheets are not in this repository (it is public). Bring them in through **More → Import from Excel** in the app.
