# 07 — Session Handover

**Last updated:** 29 November 2026, end of the Sunday session.
**The import source is settled on CSV** and a **first slice of FIN-8 is built and
committed**, but **not deployed**. The transfer process is not finished — see
"what remains" below. Run `git status -sb` before anything else.

> **Position lives in `docs/00-status.md`.** Read that first. This file is the
> detail behind it. Settled decisions are cited as `D1`–`D33`; do not re-open.

---

## 0. Start here

### 0.1 What landed today (29 Nov)

- **The format decision is made.** A three-way comparison (CSV vs QIF vs PDF) on
  seven real one-month exports found **CSV and QIF are content-identical** (same
  rows, same descriptions, same amounts, same categories) and **PDF is too
  brittle** to parse reliably. None provides a unique transaction id or an
  explicit transfer type. **CSV is the target** (it was already D10).
- **Three schema decisions (D31–D33), migration `20261129042311_transfer_import_support`:**
  - D31 — dedupe is a **multiset difference**, not a unique `fingerprint` index.
  - D32 — `Transaction.categoryId` is now **nullable** (a transfer leg has none).
  - D33 — `Account.bankRef` stores the account's own reference (last 4–5 digits).
  The migration is applied to **`dev` only** — production is untouched and still
  on the 25 Nov build.
- **A CSV parser** (`src/lib/csv-import.ts`) for both bank formats (Westpac
  8-column and Great Southern 5-column), tested against quoted fields, commas,
  CRLF and the real files.
- **Transfer detection** (`src/lib/transfer-detection.ts`) — flags a row from a
  keyword or the counterparty's `bankRef`, and *suggests* a counterparty, never
  confirms. `src/lib/fingerprint.ts` hashes the dedupe key.
- **Account setup** — `/accounts` page creates the six accounts and records each
  `bankRef`.
- **Import + review flow** — `/import` (mass file select → map each file to an
  account) → `/import/review` (tick gate: every flagged transfer must be ticked
  before "Finish"; reclassify as internal / external / not-a-transfer). Internal
  transfers link two rows via `transferGroupId`; a row with no matching leg falls
  back to one-sided instead of failing the review.

### 0.2 What is deployed

**Nothing changed.** Production is still the **25 Nov build (`8ba692e`)**. The
29 Nov work is committed to `main` but **not deployed**; the production database
does **not** yet have the `20261129042311` migration. Do not deploy until the
transfer process is finished (see 0.3).

### 0.3 What remains (the transfer process is not done)

1. **One-sided transfers.** Money to/from an account outside the six (the
   business account, Cassidy's second account) has no second leg. How to record
   and exclude these is an **open decision** (see `00-status.md` "Awaiting
   decision"). Today they land as ordinary uncategorised rows.
2. **The two-tier ledger** (`needs_review` / `confirmed`): whether the monthly
   overview counts unreviewed imported rows. Still open; blocks the Week 4
   dashboard.
3. **The balance check** — planned but not built (opening + credits − debits =
   closing, as a warning).
4. **The amount check** in the review — deferred to the existing edit dialog.
5. **Detection over-flags.** The keyword set includes `Fast Pymt`/`OSKO`, which
   are mostly *external* wages and gifts. The 29 Nov test flagged 73 of 156 rows;
   many are false positives. Tune the keyword or bank the "suggest" on `bankRef`
   first.

Then **Week 4** (dashboard, accounts list with balances, transfer pairs).

---

## 1. Working mode

Unchanged from the standing rules in `AGENTS.md`: decisions belong to Anthony
(one decision, options, a recommendation, cost to reverse), one architectural
concept per session, review every commit before it is made, one logical change
per commit.

## 2. Where things stand

| Thing | State |
|---|---|
| Import source | ✅ **CSV** (D10; CSV ≡ QIF proven 29 Nov) |
| Schema | ✅ `bankRef`, nullable `categoryId`, non-unique fingerprint (`20261129042311`) |
| CSV parser | ✅ `src/lib/csv-import.ts`, tested (11 tests) |
| Fingerprint / dedupe | ✅ multiset difference (D31) |
| Transfer detection | ✅ suggest-never-confirm, `bankRef` + keyword |
| Account setup | ✅ `/accounts` with `bankRef` |
| Import UI | ✅ `/import` mass upload + account mapping |
| Review UI | ✅ `/import/review` tick gate + transfer classification |
| Transfer linking | ⚠️ internal pairs link; one-sided falls back uncategorised |
| Balance check | ❌ not built |
| Two-tier ledger behaviour | ❓ open decision |
| Deployment | ⚠️ still 25 Nov build; 29 Nov work not deployed |
| Production migration | ⚠️ `20261129042311` not yet applied to `production` |

## 3. Next actions, in order

1. Decide the **two-tier ledger** and **one-sided transfer** questions.
2. Tune transfer detection (fewer false positives; lean on `bankRef`).
3. Add the **balance check** and the **amount check** to the review.
4. Week 4: dashboard totals, accounts list with balances, month selector,
   transfer pairs.
5. When the transfer process is settled, apply the migration to `production` and
   deploy.

## 4. The machine, as it actually is

Unchanged from the last handover, plus:

- The **dev database was reset** for the 29 Nov test (finance rows wiped, one
  household and one user kept). Anthony then created the six accounts and
  imported 156 rows across six files. **Re-wipe `dev` before any real use** —
  the test rows and accounts are disposable.
- The SSH passphrase socket is `/tmp/ssh-agent.sock` (see `AGENTS.md` section 4
  for the unlock recipe).

## 5. What was actually done (29 Nov)

**Comparison.** CSV, QIF and PDF for seven accounts were read locally (structure
and counts only). Result: CSV and QIF are byte-equivalent in content; PDF is
fragile (column interleaving shifts dates, debit/credit sign is lost, the
"personal" PDF was a mislabelled copy of the business one). Recommendation:
CSV, with the transfer matcher reading the counterparty reference.

**Schema.** `Account.bankRef`; `Transaction.categoryId` nullable;
`@@unique(householdId, fingerprint)` → `@@index`. Migration
`20261129042311_transfer_import_support`, applied to `dev`. Ripple fix: the
transactions list and table now render a null category as `—`.

**Parser + detection.** `csv-import.ts` (tokenizer + two bank profiles),
`fingerprint.ts`, `transfer-detection.ts`, with 19 new tests. Verified against
all seven real CSVs (174 rows).

**Import pipeline.** `src/server/import.ts` (multiset dedupe, `ImportBatch`,
review view, counterpart finder) and `src/actions/import.ts` (`importCsvRows`,
`finishImportReview`).

**Account setup.** `src/server/accounts.ts`, `src/actions/accounts.ts`,
`/accounts` page + form.

**UI.** `/import` (file select + account mapping) and `/import/review` (tick
gate). Nav gained `Accounts` and `Import`.

**A bug found and fixed in review:** an "internal" transfer with no matching leg
hard-failed the whole review; it now falls back to one-sided and the review
completes, reporting how many pairs linked vs one-sided.

## 6. What to read, in what order

| File | Why |
|---|---|
| `docs/00-status.md` | Position, settled D1–D33, open questions |
| `AGENTS.md` | Standing rules |
| This file | Detail behind the status |
| `docs/03-architecture.md` §12 | D31–D33 reasoning |
| `docs/reference/csv-import-findings.md` | What the exports showed |
| `docs/01-product-brief.md` | The six accounts (names updated 29 Nov) |

## 7. The session's architectural concept

**Idempotent import via multiset difference.** The bank hands over no unique
transaction id, so "have I seen this row?" cannot be answered with a uniqueness
rule — that would drop a genuine second identical purchase. Each row hashes to a
fingerprint, and the importer inserts only the *excess* over what already exists:
the same file twice, or two overlapping months, is a no-op, while a second $20
coffee on the same day still lands. The same "never trust the outside world"
instinct runs through transfer detection, which *suggests* a counterparty and
leaves the decision to a human tick.
