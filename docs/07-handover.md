# 07 — Session Handover

**Last updated:** 10 December 2026, end of the Week 7 session.
**Week 7 (reports) is built.** Next: Week 8, merchant detection & categorisation.

> Position lives in `docs/00-status.md`. Read that first.

---

## 0. Start here

### 0.1 The next blocking decision

**Week 8's merchant system — the data model.** The 3-fold system (detect →
confirm → remember) needs somewhere to hold learned merchant→category rules.
The blocking decision is the shape of that store (a `MerchantRule` table vs.
inferring from history vs. a column on `Category`) and how "exact match"
normalisation works. Put it to Anthony in the standard shape before any Week 8
build.

### 0.2 What landed today (10 Dec)

- **Reports screen** (`/reports`) with three answers on one page, drawn with
  Recharts (D38, plain, no animations):
  - **Spend by category** — a horizontal bar chart plus a ranked list with each
    category's amount and percentage. This doubles as the D37 breakdown chart.
  - **Six-month trend** — an In vs Out line chart.
  - **Month-over-month** — this month vs last month, grouped bars for the top 8
    categories plus a net summary line.
  - **Top merchants** — deferred (see below).
- Subcategories roll up into their parent (Groceries = Groceries + Fruit + Veg),
  matching the budgets screen (D37), so Reports and Budgets can never disagree
  about the same number.
- Dark mode follows the OS: chart colours are read from the app's CSS tokens at
  runtime, so there are no `dark:` variants in the chart components.
- 112 tests (6 new), typecheck, lint and build all clean.

### 0.3 What was decided and left

- **Recharts** is the charting library (D38): plain, no animations, and the
  category breakdown is a horizontal bar (Anthony's call).
- **Top merchants is deferred.** The `merchant` column exists but nothing writes
  it (imports keep the full narrative in `description`; quick-add has no merchant
  field). Rather than ship a misleading "top descriptions" list, it waits for the
  merchant system.
- **The 3-fold merchant system** (detect → confirm → remember) is scheduled for
  **Week 8**; **Bills moves to Week 9** (Anthony's decision, 10 Dec).
- **No schema change, no migration** this week. Recharts is the only new
  dependency.

### 0.4 What remains

1. **Review, commit and push** the Week 7 reports — built and passing, but not
   yet committed.
2. Week 8 — merchant detection & categorisation (FIN-13).
3. Week 9 — Bills (FIN-6).
4. Income allocation (W10), hardening (W11).
5. The amount check in the edit dialog (deferred, not forgotten).
6. Re-wipe the dev branch before any real use (rows predate the ranking fix).
7. Anthony to install the app on both phones and confirm the offline shell.

---

## 1. Working mode

Unchanged from `AGENTS.md`.

## 2. Where things stand

| Thing | State |
|---|---|
| Reports (spend by category + breakdown, trend, month-over-month) | ✅ built, awaiting commit |
| Top merchants | ⏳ deferred to Week 8's merchant system |
| Recharts | ✅ dependency added (D38) |
| Merchant system | ⏳ scheduled Week 8 (FIN-13) |
| Bills | ⏳ moved to Week 9 |
| Deployment | ⏳ Week 7 not yet pushed to `main` |

## 3. Next actions, in order

1. Review, commit and push the Week 7 reports.
2. Week 8: put the merchant-system data-model decision to Anthony in the
   standard shape, then build the 3-fold system.

## 4. The machine, as it actually is

- **Dev database** (Neon `dev` branch): unchanged — 6 accounts, 156 imported
  rows (Oct–Nov 2026, all `confirmed` but uncategorised, 36 transfer legs) and
  the 48-category tree. The rows predate the ranking fix and are uncategorised,
  so the reports screen's two category charts show empty states until real,
  categorised data exists — only the six-month trend draws. Re-wipe before real
  use.
- **SSH / git push:** the agent socket `/tmp/ssh-agent.sock` died when WSL
  rebooted after 8 Dec; it was restarted and the key reloaded this session. The
  key is passphrase-protected — reload with `bash ~/unlock-ssh.sh` after any
  future reboot (recipe in `AGENTS.md`).
- A test clone exists at `~/repos/life-organiser-optc` — safe to delete.

## 5. What was actually done (10 Dec)

- `src/lib/report-maths.ts` — pure helpers: the six-month window and the
  subcategory→top-level roll-up.
- `src/server/reports.ts` — the three report queries, household-scoped.
- `src/components/reports/report-charts.tsx` — the three Recharts components,
  client-side, colours read from the app's CSS tokens at runtime.
- `src/app/(app)/reports/{page,loading,error}.tsx` — the screen and its states.
- `tests/report-maths.test.ts` — 6 tests.
- `package.json` / `pnpm-lock.yaml` — added `recharts`.
- `src/app/globals.css` — four theme-aware chart colours (light + dark).
- `src/lib/nav.ts` — "Reports" is now a real link (desktop sidebar).
- `src/app/(app)/dashboard/page.tsx` — a phone-only "Reports" link, since the
  bottom tab bar is already full.

## 6. What to read, in what order

| File | Why |
|---|---|
| `docs/00-status.md` | Position, settled D1–D38, open questions |
| `AGENTS.md` | Standing rules |
| This file | Detail behind the status |
| `docs/04-roadmap.md` | The Week 8/9 reorder and what Week 8 holds |
| `docs/02-features.md` | FIN-13 (the merchant system) |

## 7. The session's architectural concept

**Reports are derived data — computed on the server, drawn on the client.** Every
figure is a sum over the live ledger at read time, never stored, so a report can
never drift from the transactions it describes. The chart library is the one
client-side piece, and even it is a pure function of the data handed to it: it
cannot fetch, and it cannot disagree.
