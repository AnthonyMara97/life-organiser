# 07 — Session Handover

**Last updated:** 1 December 2026, end of the Monday session.
**The transfer process is complete** — detection rebuilt (hashed account refs,
ranked matching), committed and pushed to GitHub (`76ceade`). **Week 4 (the
dashboard) is next.**

> Position lives in `docs/00-status.md`. Read that first.

---

## 0. Start here

### 0.1 What landed today (1 Dec)

- **Transfer detection rebuilt.** `classifyImportedRow` (in
  `src/lib/transfer-detection.ts`) replaces `detectTransferCandidate` and
  classifies every imported row as `ordinary` / `internal` / `incoming` /
  `outgoing`, prefilled for review; ordinary rows auto-confirm. The review
  screen now shows only genuine candidates, prefilled.
- **Over-flagging cut.** "Fast Pymt"/"OSKO" are payment *rails*, not transfer
  markers — they now mark a row as money-movement only. The 29 Nov keyword set
  flagged ~48% of rows; this drops to the transfer-marker rows plus the silent
  transfers recovered by amount matching.
- **Silent transfers caught.** Amount+date matching runs across the whole batch,
  so the mortgage (which arrives as "Fast Pymt In … Mortgage") is now paired
  with its "-OSKO" leg.
- **Merchant purchases excluded.** A `Card Purchase`/`EFTPOS`/`BPAY` row can
  never be a transfer leg — the "$20 business deposit ↔ shop purchase" false
  pair is gone.
- **Account numbers hashed (D34).** `Account.bankRef` now stores a sha256 hash of
  the full account number, matched by hashing digit-runs in narratives — never
  the number itself. Refines D33 (the last-4-digit reference was ambiguous).
- **Ranked matching.** When several rows share an amount, the closest date and
  matching reference words win instead of an arbitrary "first" match.
- **89 tests** (was 79 on 29 Nov).

### 0.2 What is deployed

**Nothing changed.** Production is still the 25 Nov build (`8ba692e`). The code
is on `main`, but the `20261129042311` migration has **not** been applied to
`production`. Deploying is a separate, deliberate step (apply the migration, then
verify the deployed app).

### 0.3 What remains

1. **The two-tier ledger** (`needs_review` / `confirmed`): does the dashboard
   count unreviewed imported rows? Still open — blocks Week 4.
2. **One-sided transfers** — deferred to Week 4, to be resolved by categories
   (including a "friend transfers" category), not by a special flag.
3. **Week 4** — dashboard, accounts list with balances, month selector, transfer
   pairs.
4. **Balance check + amount check** in the review — still not built.
5. **Deploy** — apply the migration to `production` once Week 4 settles the
   ledger question.

---

## 1. Working mode

Unchanged from `AGENTS.md`: decisions belong to Anthony, one architectural
concept per session, review before commit, one logical change per commit.

## 2. Where things stand

| Thing | State |
|---|---|
| Import source | ✅ CSV (D10) |
| Transfer detection | ✅ rebuilt — classify + rank (1 Dec) |
| Account reference | ✅ sha256 hash of full number (D34, refines D33) |
| Dedupe | ✅ multiset difference (D31) |
| Review UI | ✅ prefilled candidates, ordinary auto-confirmed |
| Balance check | ❌ not built |
| Amount check | ❌ deferred to the edit dialog |
| Two-tier ledger | ❓ open — blocks Week 4 |
| Deployment | ⚠️ still the 25 Nov build; migration not applied to `production` |

## 3. Next actions, in order

1. Decide the **two-tier ledger** (first thing in the Week 4 session).
2. Week 4: dashboard totals, accounts list with balances, month selector,
   transfer pairs.
3. Add the **balance check** and **amount check** to the review.
4. Apply the migration to `production` and deploy.

## 4. The machine, as it actually is

- The **dev database** has 6 accounts (bank refs are now hashes) and 156
  disposable test rows from the 1 Dec re-test. That import predates the ranking
  fix, so a fresh re-import would show the corrected pairings. Re-wipe before any
  real use.
- **SSH / git push:** the key `~/.ssh/id_ed25519` is passphrase-protected. The
  agent runs on `/tmp/ssh-agent.sock`; after a reboot run `bash ~/unlock-ssh.sh`
  to reload the key (recipe is in `AGENTS.md`).
- A test clone exists at `~/repos/life-organiser-optc` — safe to delete now that
  the work is merged to `main`.

## 5. What was actually done (1 Dec)

Built in the clone, then merged to `main` and pushed:

- `src/lib/account-ref.ts` — `accountNumberHash` + `accountNumberCandidates`.
- `src/lib/transfer-detection.ts` — the classifier: account-number hash match
  (high), amount+date match with a member-name confidence boost (medium/low),
  transfer marker → incoming/outgoing, else ordinary. `isTransferLike` gates
  which rows can be a transfer leg.
- `src/server/import.ts` — passes member surnames into the classifier; the
  counterpart finder requires a transfer-like leg and picks the closest date.
- `src/actions/accounts.ts`, `src/lib/validation/accounts.ts`,
  `src/components/accounts/account-form.tsx` — account number is hashed before
  storage; the form asks for the full number.
- `src/app/(app)/accounts/page.tsx` — no longer prints any reference.
- `src/components/import/review-screen.tsx` — prefilled candidates, ordinary
  rows collapsed and auto-confirmed, a "check the account" hint on low/medium
  confidence.
- `tests/transfer-detection.test.ts` — rewritten + new ranking/isTransferLike
  coverage.

## 6. What to read, in what order

| File | Why |
|---|---|
| `docs/00-status.md` | Position, settled D1–D34, open questions |
| `AGENTS.md` | Standing rules, including the SSH unlock recipe |
| This file | Detail behind the status |
| `docs/03-architecture.md` §12 | D34 reasoning |

## 7. The session's architectural concept

**Matching on a one-way hash instead of the secret.** The bank narrative names an
account by its number, but the app must never store or show a real account
number. It stores a sha256 hash and matches by hashing each digit-run in the
description — so the data is useless if the database leaks, yet matching is
unambiguous. The same "never trust the outside world" instinct runs through the
whole importer: it ranks candidates and leaves the final decision to a human
tick.
