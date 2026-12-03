# 07 — Session Handover

**Last updated:** 3 December 2026, end of the Week 4 session.
**Week 4 (the dashboard) is complete, committed, pushed and deployed.** The
two-tier ledger is settled (D35), and the `20261129042311` migration is applied
to `production`.

> Position lives in `docs/00-status.md`. Read that first.

---

## 0. Start here

### 0.1 The next blocking decision

**The balance check in the import review.** FIN-8 still lacks a balance check and
an amount check. The amount check is already deferred to the edit dialog; the
balance check — reconcile the statement's closing balance against the account's
running balance, per `docs/reference/csv-import-findings.md` §4 — is the next
build item. Its exact behaviour (what is captured from the CSV, and when a
mismatch is surfaced) is the likely next decision to put to Anthony.

### 0.2 What landed today (3 Dec)

- **Dashboard** — month in/out/net, recent activity, an "uncategorised" count and
  an "awaiting review" count under "Needs attention", and the month's transfer
  pairs. Replaces the placeholder.
- **Accounts list with computed balances** — `openingBalanceCents` plus the sum of
  live transactions, one grouped query, both tiers counted.
- **Shared month selector** — one component used by the dashboard and the
  transactions screen; the transactions screen carries its filters across month
  changes.
- **Two-tier ledger settled (D35)** — the dashboard counts both `needs_review` and
  `confirmed`; the unvetted slice is surfaced, not hidden.
- **94 tests** (was 89).

### 0.3 What was decided and left

- **Manual transfers: import-only for now.** A transfer between own accounts is
  created by the import review only; there is no manual "record a transfer" form.
  Manual entry arrives with Week 10 income allocation.
- **Transactions "net" still counts transfer legs.** For a same-month pair the two
  legs cancel; a cross-month transfer leaves an orphaned leg in the net (spotted
  during the "Done when" check: a $50 "Destiny's birthday" transfer straddling
  31 Oct / 1 Nov). Cleaning this up is deferred to Week 10.

### 0.4 What remains

1. **Balance check + amount check** in the review — not built (the amount check is
   deferred to the edit dialog).
2. **Bills (W8), income allocation (W10), hardening (W11).**

---

## 1. Working mode

Unchanged from `AGENTS.md`: decisions belong to Anthony, one architectural
concept per session, review before commit, one logical change per commit.

## 2. Where things stand

| Thing | State |
|---|---|
| Import source | ✅ CSV (D10) |
| Transfer detection | ✅ rebuilt — classify + rank (1 Dec) |
| Account reference | ✅ sha256 hash of full number (D34) |
| Dedupe | ✅ multiset difference (D31) |
| Review UI | ✅ prefilled candidates, ordinary auto-confirmed |
| Two-tier ledger | ✅ D35 — dashboard counts both tiers, unvetted slice surfaced |
| Dashboard | ✅ month in/out/net, recent activity, uncategorised + awaiting-review, transfer pairs |
| Accounts balances | ✅ computed (opening + live transactions) |
| Month selector | ✅ shared component |
| Manual transfers | ⏳ deferred to Week 10 |
| Transactions net vs transfers | ⏳ deferred to Week 10 (cross-month orphan leg) |
| Balance check | ❌ not built |
| Amount check | ❌ deferred to the edit dialog |
| Deployment | ✅ Week 3 + Week 4 deployed; migration `20261129042311` applied (3 Dec) |

## 3. Next actions, in order

1. Add the balance check and amount check to the review.
2. Week 5 (budgets).

## 4. The machine, as it actually is

- The **dev database** has 6 accounts (hashed bank refs) and 156 disposable test
  rows from the 1 Dec re-test; they predate the ranking fix, and a cross-month
  transfer ("Destiny's birthday", 31 Oct / 1 Nov) leaves an orphaned leg in
  November's transactions net. Re-wipe before any real use.
- **SSH / git push:** the key `~/.ssh/id_ed25519` is passphrase-protected. The
  agent runs on `/tmp/ssh-agent.sock`; after a reboot run `bash ~/unlock-ssh.sh`
  to reload it (recipe in `AGENTS.md`). The 3 Dec push was done directly in a
  terminal window (no agent), so the agent is not currently loaded.
- A test clone exists at `~/repos/life-organiser-optc` — safe to delete.

## 5. What was actually done (3 Dec)

- `src/server/dashboard.ts` — `getMonthOverview`, `getOutstandingCounts`,
  `getRecentActivity`, `listTransferPairs`; every total counts both tiers and
  excludes transfer legs.
- `src/lib/transfer-pairs.ts` — pure helper: transfer legs → from/to pairs.
- `src/components/month-selector.tsx` — shared month navigation.
- `src/app/(app)/dashboard/page.tsx` — the dashboard, replacing the placeholder.
- `src/server/accounts.ts` — `listAccountsWithBalances`.
- `src/app/(app)/accounts/page.tsx` — balances shown; stale bank-reference copy
  corrected to D34.
- `src/app/(app)/transactions/page.tsx` — uses the shared month selector.
- `tests/transfer-pairs.test.ts` — 5 tests.
- `src/lib/validation/accounts.ts`, `prisma/schema.prisma` — D33→D34 comment fixes.

## 6. What to read, in what order

| File | Why |
|---|---|
| `docs/00-status.md` | Position, settled D1–D35, open questions |
| `AGENTS.md` | Standing rules, including the SSH unlock recipe |
| This file | Detail behind the status |
| `docs/03-architecture.md` §12 | D35 reasoning |

## 7. The session's architectural concept

**Derived data is computed, not stored.** Balances and totals — the month's
in/out/net, the "uncategorised" and "awaiting review" counts, an account's
balance — are sums and counts over transactions at read time. There is no
`balance` or `total` column to drift out of sync: the schema stores only opening
balances, and the dashboard derives everything else with SQL aggregates. The rule
already existed for budgets; Week 4 is the first screen that reads balances and
totals back out, which is what makes it trustworthy.
