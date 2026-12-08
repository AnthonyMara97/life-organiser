# 07 — Session Handover

**Last updated:** 8 December 2026, end of the Week 5 session.
**Week 5 (budgets) and the FIN-8 balance check are complete, committed and
pushed.** No schema change, so no migration.

> Position lives in `docs/00-status.md`. Read that first.

---

## 0. Start here

### 0.1 The next blocking decision

**Week 7's charting library.** The category breakdown chart was deferred from
Week 5 to Week 7 (reports), where "charting with a React library" was already
planned. Choosing the library is a new dependency, so it is the next blocking
decision. Week 6 (PWA — deliberately light) comes first and has no blocking
decision of its own.

### 0.2 What landed today (8 Dec)

- **FIN-8 balance check (D36)** — the importer now reads the balance column and
  verifies each statement against itself: opening balance derived from the first
  row, row order detected (newest-first vs oldest-first), and a mismatch surfaced
  as a warning that never blocks. Pure function + 5 tests.
- **Week 5 budgets (D37)** — the budgets screen at `/budgets`: month creation,
  copy-last-month, per-category lines with progress bars, an "unbudgeted" figure,
  and child→parent roll-up. `attributeSpend` (pure) + 7 tests.
- **106 tests** (was 94). Typecheck, lint and build all clean.

### 0.3 What was decided and left

- **Balance check = file-internal, warn-not-block (D36).** Confirmed against the
  real CSVs: all seven reconcile, so healthy imports are quiet; a cut-down file
  would warn. The amount check remains deferred to the edit dialog.
- **Roll-up (D37):** a parent's "spent" sums its children; one line per tree
  (enforced in the action); "unbudgeted" is spend no line covers — distinct from
  "uncategorised", which has no category. The breakdown chart stays in Week 7.
- **Category tree** drafted and agreed (Housing→Mortgage, Utilities→Electricity/
  Gas/Water/Internet, etc.) — applied to the dev branch for the demo, not seeded
  (XC-4 still deferred).

### 0.4 What remains

1. **Bills (W8), income allocation (W10), hardening (W11).**
2. The amount check in the edit dialog (deferred, not forgotten).
3. Re-wipe the dev branch before any real use (rows predate the ranking fix).

---

## 1. Working mode

Unchanged from `AGENTS.md`.

## 2. Where things stand

| Thing | State |
|---|---|
| Balance check | ✅ D36 — file-internal, direction-detected, warn-not-block |
| Amount check | ⏳ deferred to the edit dialog |
| Budgets | ✅ month creation, copy-last-month, lines, progress bars, unbudgeted, roll-up |
| Breakdown chart | ⏳ deferred to Week 7 |
| Deployment | ⏳ pushed to `main` — auto-deploys; production has no finance data, so screens show empty states |

## 3. Next actions, in order

1. Week 6 — PWA (manifest, icons, install prompt, offline shell; mobile pass).
2. Week 7 — Reports (spend by category, trends, top merchants) plus the charting
   library and the deferred breakdown chart.

## 4. The machine, as it actually is

- **Dev database** (Neon `dev` branch): 6 accounts, 156 imported rows (Oct–Nov
  2026, all `confirmed` but uncategorised, 36 transfer legs), and the 48-category
  tree added 8 Dec. The rows predate the ranking fix — re-wipe before real use.
- **A dev server was started** (detached, `pnpm dev`, logs at
  `/tmp/devserver.log`) so the app could be explored at `http://localhost:3000`.
  It dies with the WSL session; restart with `pnpm dev`.
- **SSH / git push:** the agent runs on `/tmp/ssh-agent.sock` (started 8 Dec);
  reload with `bash ~/unlock-ssh.sh` after a reboot (recipe in `AGENTS.md`).
- A test clone exists at `~/repos/life-organiser-optc` — safe to delete.

## 5. What was actually done (8 Dec)

- `src/lib/csv-import.ts` — parser reads the balance column (signed cents, CR/DR
  aware); `reconcileStatementBalance` (pure, direction-aware).
- `src/actions/import.ts` — runs the check per file, returns warnings.
- `src/components/import/import-form.tsx` — shows warnings, links to review.
- `src/lib/budget-maths.ts` — `attributeSpend` (roll-up + unbudgeted),
  `budgetBarState`.
- `src/server/budgets.ts` — `getBudgetOverview`.
- `src/actions/budgets.ts` — create / copy / set / remove.
- `src/lib/validation/budgets.ts` — Zod.
- `src/app/(app)/budgets/page.tsx`, `src/components/budgets/budget-overview.tsx`.
- `src/lib/nav.ts` — Budgets is a link.
- `tests/csv-import.test.ts` (+5), `tests/budget-maths.test.ts` (+7).

## 6. What to read, in what order

| File | Why |
|---|---|
| `docs/00-status.md` | Position, settled D1–D37, open questions |
| `AGENTS.md` | Standing rules |
| This file | Detail behind the status |
| `docs/03-architecture.md` §12 | D36, D37 reasoning |

## 7. The session's architectural concept

**Derive, don't store — and don't assume what the input doesn't say.** A bank CSV
has a running-balance column but no "opening balance" field, and the two banks
export in opposite orders; so the importer derives the opening balance from the
first row and detects the direction rather than trusting "rows are
chronological" — a naive "sort and sum" would have false-flagged the real
`anth-personal` export. The budget follows the same rule from the other side:
"spent" is summed from transactions and rolled up from children to parent, never
stored.
