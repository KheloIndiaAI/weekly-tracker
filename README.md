# Activity Tracker

An activity tracker for three PMUs — **SGM**, **NSDF** and **Khelo India** — that looks and prints like their Excel sheets and edits like a doc.

- **Khelo India** uses the action-tracker layout: group bands across the sheet, with a component, task, the officer or team responsible, status and next steps on each row. An uploaded sheet with no heading rows is grouped by its Component cells instead.
- **SGM** and **NSDF** use the priority-activity-list layout: group bands across the sheet, a component per row, status and next step.
- Tap a row to edit it in a side panel (desktop) or bottom sheet (phone). Changes save as you go, with undo for deletes.
- Formatting: whole-row colour, single-cell colour, bold words, and red/blue/bold task text — all kept on Excel import and export, and read from Word and PDF uploads.
- The Khelo India login can show one officer's or team's rows, from the list beside the search box. Cells naming several people count for each of them.
- Each group (component) has its own colour on its heading and down the sides of its rows, so groups are easy to tell apart.
- Each week is its own sheet. Start a new week by carrying rows over (optionally leaving out finished ones).
- Import a week from Excel, CSV, PDF, Word or pictures of the sheet; download `.xlsx`, `.pdf` (made in the app, so its pages are always A4 landscape; Latin letters only, other scripts show as `?`) or a PowerPoint deck, or print (A4 landscape on browsers that follow it; Safari and "Microsoft Print to PDF" don't, so use Download as PDF there). Whoever uploads picks which week the file is for before it can be imported. The first time a PMU's sheets are opened in a new week, that week's sheet is made automatically from the latest one, rows and all (comments and documents stay with the earlier week). See [Importing](#importing).
- **Installable app (PWA)**: opens full screen from the home screen or desktop. The install prompt is shown one time only (Chrome, Edge, Android; iPhone gets Share → Add to Home Screen instructions) and never once installed. The service worker (`public/sw.js`) keeps only the app's own files, never sheet data. Icons come from `node scripts/make-icons.mjs`.
- **Admin tracking** (super admin only): the Overview has two pages. *Dashboard* shows today's priorities, each with its follow-up beside it: items are weekly unless set to daily, and "Followed up" logs it and moves the item to its next date. *Sections* gives every section of every PMU its own tab with each item's last update and follow-up. Rows are stamped when a PMU saves them, so quiet items show "No update for N days". Follow-ups live in their own D1 tables (migration `0003`), apart from the PMUs' sheets. Each PMU also has a *How admin sees it* tab (`/<pmu>/admin-view`): its own sections laid out the way the admin's Sections page shows them, built from its own sheet, with the admin's follow-up dates (last and next, and how often) and the notes the admin wrote on its own items, including earlier ones (`GET /api/pmus/:pmu/followups`). It never shows who wrote a note, and the follow-up controls stay admin-only. The admin's follow-up panel says that the notes are visible to the PMU.
- **Hide controls** (on a computer): the button at the top right (in line with a PMU's page tabs; for the super admin, an icon after *More*) hides everything above the sheet (week and actions, search and filters, formatting), leaving the team, week and save state beside it. The choice is remembered on that device.
- **Formatting toolbar** (sheet view on a computer, for whoever can edit): click a cell, then set its font, bold, italic, underline, text colour, fill colour and alignment, or clear its formatting; Ctrl or Shift + click picks several cells, and one button picks the whole sheet. It also adds a row below, marks rows done and deletes rows, with Undo and Redo (Ctrl + Z / Ctrl + Y) for the changes made on that screen. Text size is one for the whole sheet (*All cells*): cells can't be sized one by one, and new rows take the sheet's size. Formatting is saved with the row, carries into a new week, prints and goes into the downloaded Excel file; importing a file does not read it back (bold words and fills still are). Changing only the lettering does not count as an update to the task. Clicking elsewhere, or Esc, lets the picked cells go.
- **Rows, as in a spreadsheet** (same places): point at a row and its number turns into a checkbox; tick it to pick the row, tick more to add them, Shift + click for a range. The heading above the numbers does the same for every row shown. A bar then moves them up or down or to another group, duplicates, marks done or deletes them. Drag a row number to reorder, taking any other picked rows with it. Click the number, or its corner button, to open the whole row. Right-click a row for cut, copy, paste, clear, insert, duplicate, delete, move, priorities, formatting, comments and documents (copy and paste need the browser's permission).
- **Numbering**: when the sheet is narrowed (Priorities, Open, Done, comments, an officer or a search), the rows shown are numbered 1, 2, 3 in order. *Show all* brings back their usual numbers.
- **Slides** (super admin): the *Slides / Sheet / Cards* switch on a team's sheet starts on Slides, which shows each row as one slide in the sheet's colours: the group as the heading, the component, then *Description*, *Current status* and *Next action* boxes and the *Action / comment* bar. The filters, search and week chooser decide which rows are slides. In *Edit*, click any box to write in it and format it with the same toolbar as the sheet; add, duplicate, delete, move up or down (or drag a thumbnail), mark done and set priority; pick several slides with their checkboxes; Shift + click picks everything up to the slide clicked, and Ctrl / ⌘ + click picks single ones. A slide is a row, so every change is a change to the sheet. The thumbnail panel marks priority and done slides. *Start slideshow* is full screen (arrows, Space, Home / End, a number then Enter, G for all slides, F for full screen, + and − to zoom, Esc; swipe on touch screens). *More → Download as PowerPoint* saves the slides shown, and *Print* puts one slide on each page. A paperclip on a box opens the documents attached to that cell, and, in *Edit*, attaches, replaces or deletes them; files on *Component* or *Responsibility*, which have no box, are marked beside the sub component. In the slideshow they can only be opened. The PowerPoint download names the files but does not contain them. On a phone held upright a slide is stacked, one part under another, at a readable size, and *Grid* stands in for the thumbnail panel. Each PMU sees its own slides, read only, under *How admin sees it → Slides*.
- **Comments column and search**: the super admin writes straight into a row's box in the *Comments* column on the right of the sheet (signed `JS`) and saves it with the tick (or Ctrl + Enter, or by clicking away). The PMU can't write or delete there, but either side can resolve or reopen a comment. The column is left off printouts. The search in the super admin's top bar looks through the latest week of all three PMUs and opens the row that is picked.
- **Cell comments** (PMU logins only): a PMU can put a comment on any single cell, marked by a red corner as in Excel. It is private to that login: the server never sends it to the super admin. All logins share one password, so this keeps the comments off the admin's screens, not from someone who signs in as the PMU.
- **Cell documents**: a PMU or the super admin can attach files to any cell (up to 10 per cell, 10 MB each), and replace or delete them. A cell with files shows a paperclip and their number. Each opens in a new tab: PDFs, pictures and text in the browser, `.docx`, `.xlsx` and `.csv` in the app's own reading page, and other Office files download. They are stored in D1 (migration `0008`), so they count towards the database's size limit.
- Cell comments and documents belong to one week's sheet: they are not carried into a new week, and are removed when that week is replaced or deleted.
- **Today's priorities**: the super admin and each PMU's own login star tasks (latest week only). A starred task stays where it is, with its star filled; both sides see it. *Priorities* filters the sheet and Sections to them, and the dashboard lists them, marking the ones the team starred. A PMU can take off its own stars but not the admin's. A task loses its star when it is marked done. Stored in its own D1 table (migrations `0004` and `0009`).
- **Notifications**: each PMU login has a bell in the top bar, and hears what the super admin has newly done on its sheet (a priority, a comment or a follow-up note). The super admin has none. Opening the list clears the alert; each notification stays until it is dismissed with its cross or *Clear all*. Stored in its own D1 table (migrations `0005` to `0007`).
- **Add from note**: type or paste a note, record audio, or drop an audio file, and the AI adds new rows (new groups included) and updates the status, next steps (and on the tracker the responsibility) of rows already on the sheet. Undo takes it all back. Needs the `GROQ_API_KEY` secret; audio and text go to Groq and recordings aren't kept.

## Importing

Every file is read on the person's own device; nothing is sent to another service. The libraries' own files (text recognition and PDF image decoders) are served by the app from `/vendor/` (`vite-vendor-files.ts`).

- **Excel** (`.xlsx`) and **Word** (`.docx`) keep groups, merged cells, colours and bold text. **CSV** keeps the text.
- **PDF** saved or printed from Excel, Word or a browser, with cell borders, keeps the same.
- **Pictures and scans** (`.png`, `.jpg`, `.webp`, `.bmp`, `.gif`, scanned PDFs, or a Word file holding pictures) are read by text recognition (Tesseract, English). The table needs visible borders, and the result must be checked: letters can be wrong or missing, and bold text is not detected. Several pictures can be chosen as the pages of one sheet.
- Old `.xls` and `.doc` files and HEIC or TIFF pictures can't be read; save them in one of the kinds above.

## Users

One super admin sees and edits all three PMUs' sheets (status, rows, groups, weeks and imports) and has an overview; each PMU login sees and edits only its own PMU. A PMU's private cell comments and its notifications stay with that PMU's login. The sheet shows who saved last ("Super Admin" for the admin's changes). Login IDs are defined in `src/lib/users.ts`. All logins share one password, held as a Cloudflare secret — never in this repository.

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

Every push to `main` deploys automatically through GitHub Actions (`.github/workflows/deploy.yml`): tests, build, database migrations, `wrangler deploy`. It uses two repository secrets: `CLOUDFLARE_API_TOKEN` (a token that can deploy this Worker and edit its D1 database) and `CLOUDFLARE_ACCOUNT_ID`.

### Working together

- **Nobody needs the Cloudflare token to contribute.** Pushing to `main` is enough; GitHub deploys it. That also means a push to `main` changes the live site and the live database.
- Run `git pull --rebase` before you start and again before you push.
- For a database change, add a new file in `migrations/` with the next number. Never edit or rename one that has been applied. Pull first, so two people don't pick the same number.
- Don't delete or overwrite stored data in a migration or in code without agreeing it first. D1 Time Travel can restore the database to an earlier time, but only for a limited number of days.
- To deploy again without a new commit, use **Actions → Deploy → Run workflow**. Don't re-run an old failed run after newer commits: it publishes the older code.
- The repository is public. Never commit passwords, tokens, database exports or PMU data.

### If the deploy fails with error 7403

`CLOUDFLARE_API_TOKEN` can't reach the database. Create a token from the **Edit Cloudflare Workers** template, add **D1: Edit**, limit it to the account that hosts the tracker, and save it with `gh secret set CLOUDFLARE_API_TOKEN` (the repository owner does this). If the token has an end date, the deploy will fail again when it passes.

The workflow applies new files in `migrations/` to the live database before deploying. Migrations change the live database only; nothing from a local database is ever copied to it. First-time setup:

```sh
npx wrangler secret put APP_PASSWORD
npx wrangler secret put SESSION_SECRET
npx wrangler secret put GROQ_API_KEY      # for "Add from note"
npm run db:migrate:remote
npm run deploy
```

The PMUs' sheets are not in this repository (it is public). Bring them in through **More → Import a file** in the app.
