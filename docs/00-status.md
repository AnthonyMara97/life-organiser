# 00 — Status

> **Read this first.** One page: where the project is, what is settled, what is
> open. Everything else in `docs/` is reference. Rewritten at the close of every
> session, alongside `07-handover.md`.
>
> If you cannot state POSITION in one line after reading this, read
> `04-roadmap.md` before you say anything.

---

**POSITION:** Week 7 (reports) **complete** — spend by category (a horizontal
bar chart plus a ranked list, doubling as the D37 breakdown chart), a six-month
trend and a month-over-month comparison, drawn with Recharts (D38, plain, no
animations). "Top merchants" is deferred until the merchant system lands. Week 8
is now **merchant detection & categorisation** (the 3-fold system); **Bills
moves to Week 9**. Week 8's design decisions are settled and recorded
(D39–D41); the build starts next session with a `MerchantRule` table (a schema
migration will follow). 112 tests pass; typecheck, lint and build are clean.

**Deployed at:** `https://life-organiser-eight.vercel.app` (auto-deploys from
`main`; production data on the Neon `production` branch).

| | |
|---|---|
| **Done** | Database on Neon (19 Nov) · Auth.js + allowlist (20 Nov) · `User` provisioning (21 Nov) · separate `dev` data branch (23 Nov) · app shell closed against XC-3 (23 Nov) · **deployed and signed in from a phone (23 Nov)** · **two-person allowlist test (24 Nov)** · **Phase 1 finance schema + production migration (24 Nov)** · **transactions list (24 Nov)** · **quick-add expense form (24 Nov)** · **edit/delete with a 10-second undo, soft delete (25 Nov)** · **categories with archive (25 Nov)** · **filters — account, category, status, text (25 Nov)** · **mentor review access (25 Nov)** · **Week 3 deployed to production (25 Nov)** · **six-account structure recorded + business account settled (25 Nov)** · **real-export import investigation (25 Nov)** · **import format settled on CSV (29 Nov)** · **FIN-8 first slice — parser, dedupe, accounts, review screen (29 Nov)** · **transfer detection rebuilt — hashed refs, ranked matching (1 Dec)** · **Week 4 dashboard — month in/out/net, recent activity, uncategorised count, transfer pairs, computed account balances, shared month selector (3 Dec)** · **Week 4 deployed to production — migration `20261129042311` applied and app verified (3 Dec)** · **FIN-8 balance check — statement verified against itself, warns never blocks (8 Dec)** · **Week 5 budgets — month creation, copy-last-month, lines + progress bars, unbudgeted, roll-up (8 Dec)** · **Week 6 PWA — manifest, icon, install prompt, offline shell; loading/error states on every screen; 16px form controls (9 Dec)** · **Week 7 reports — spend by category + breakdown chart, six-month trend, month-over-month; top merchants deferred to the W8 merchant system (10 Dec)** |
| **In progress** | — |
| **Not started** | Merchant detection & categorisation (W8) · Bills (W9) · income allocation (W10) · hardening (W11) · The amount check (deferred to the edit dialog) · Top merchants (FIN-7 remainder, gated on the merchant system) |
| **Unverified** | The quick-add form on the deployed app (production has no accounts or categories yet, so it shows the setup note) · edit/delete on the deployed app for the same reason — both were verified locally against `dev` · the ranking fix (the dev re-test predates it — re-import to confirm) · the PWA install and offline shell on a real phone · the reports charts against categorised data (the `dev` branch is uncategorised, so the two category charts show empty states; only the six-month trend draws) |

## Awaiting decision

Each of these must be put to Anthony in the standard shape — the decision, two or
three options, a recommendation stating what it entails and why, the cost to
reverse. Never as a bare question.

1. *(Resolved 15 Dec — recorded as D39–D41.)* The Week 8 merchant data model
   is settled: a `MerchantRule` table (D39), a merchant-enrichment database as
   a fallback source (D40), and Jev for classification with an 80% gate (D41).

   Two items are open but not blockers — resolve at build time:

   - Which enrichment API we can actually get: **Basiq Enrich** is
     partner-gated, so the build needs a working key or a fallback
     card-descriptor resolver for the card-purchase rows (D40).
   - Validate the 80% cut-off against the labelled `dev` rows before
     trusting it — the confidence score is Jev's calibrated probability, the
     number trained to be accurate.

## Settled — do not re-ask, do not present as a choice

Full reasoning in `03-architecture.md` §12; environments in §11. Cite the ID.

| ID | Decision |
|---|---|
| D1 | Single Next.js app, no separate API |
| D2 | TypeScript strict |
| D3 | PostgreSQL + Prisma |
| D4 | Money as signed integer cents |
| D5 | Google sign-in with a two-email allowlist |
| D6 | Finances built first |
| D7 | *(superseded by D10)* Drive via Picker + `drive.file` scope |
| D8 | AI capture deferred to Phase 4 |
| D9 | App name: Life Organiser |
| D10 | CSV upload replaces Drive in v1 — reverses D7 |
| D11 | Component caching off |
| D12 | `@types/node` tracks the runtime (^26) |
| D13 | Calendar days are ISO strings; arithmetic in `src/lib/dates.ts` |
| D14 | Neon for dev and production; the CLI uses the direct connection |
| D15 | `next-auth` pinned to `5.0.0-beta.32`, exactly |
| D16 | JWT sessions; `User` row on first sign-in; no Prisma adapter |
| D17 | The single `Household` row is inserted by hand once |
| D18 | `@prisma/adapter-pg@7.10.1` + `pg` as the driver adapter |
| D19 | Plain Tailwind for the app shell; no shadcn/ui in Week 1 |
| D20 | A `dev` Neon branch holds local data; `production` is for the deployed app |
| D21 | Dark mode follows the OS; no in-app toggle |
| D22 | Vercel env vars are Production-only; previews have no database |
| D23 | Monthly budget periods, with allocation triggered by each income event |
| D24 | FIN-12 income allocation is P1; AI capture is cut from the 16-week plan |
| D25 | `Transaction.billId` links a payment to the bill it settles |
| D26 | One household savings target (amount + date); no goals module |
| D27 | Deleting a transaction is a **soft delete** (`deletedAt`); undo clears it |
| D28 | shadcn/ui's dialog and Sonner toast are in, adapted to the role tokens |
| D29 | A third allowlisted address — Anthony's mentor — has review access (extends D5) |
| D30 | Cassidy's business account is an ordinary tracked account; its inflows are household income |
| D31 | Import dedupe is a multiset difference (insert only the excess over what exists) |
| D32 | `Transaction.categoryId` is nullable — a transfer leg has no category |
| D33 | `Account.bankRef` stores each account's own reference (last 4–5 digits, never displayed) |
| D34 | `Account.bankRef` stores a sha256 hash of the full account number (refines D33 — the last-4 reference was ambiguous) |
| D35 | The dashboard counts both ledger tiers (`needs_review` / `confirmed`); the unvetted slice is surfaced under "Needs attention" |
| D36 | The import balance check verifies a statement against itself (opening balance derived, row order detected); a mismatch warns, never blocks |
| D37 | A budget line on a parent rolls up its children's spend (one line per tree); unbudgeted spend is surfaced; the breakdown chart stays in Week 7 |
| D38 | Charts are drawn with Recharts, plainly — no animations, theme colours from the app's role tokens; the category breakdown is a horizontal bar |
| D39 | Merchant detection is the 3-fold system (detect → confirm → remember); learned merchant→category rules live in a `MerchantRule` table keyed on a normalised merchant string and auto-confirm on match |
| D40 | A merchant-enrichment database/API is included as a fallback for unknown merchants, cached into `MerchantRule` — never the source of truth |
| D41 | Jev (TypeSafe System One via OpenRouter) returns a confidence score and the pipeline is gated at 80% — ≥ 80% auto-confirms, below it the row stays in `needs_review` with Jev's guess pre-filled |

**When a document and the live system disagree, the live system wins — say so and
ask.** Neon, Google Cloud and Vercel hold state this repository cannot see. A
patch of this repo is not evidence about any of them.

## Housekeeping

- **`ALLOWED_EMAILS` is type Config** (recreated 24 Nov; one Production row,
  readable with Reveal Value). The value holds three addresses — Anthony, his
  wife, and his software-development mentor, who reviews the work (D29). The
  Secret type was the cause of the 24 Nov lockout — keep this one Config.
- **The `dev` branch holds the 1 Dec re-test:** 6 accounts and 156 imported rows
  (Oct–Nov 2026, all `confirmed` but uncategorised, 36 transfer legs) plus the
  48-category tree added 8 Dec for the Week 5 demo. The rows predate the ranking
  fix, so transfer pairs are approximate — **re-wipe before any real use.**
  Production has **0** finance rows.
- **`pnpm db:seed` remains deferred** until the demo household exists (XC-4); a
  second household would break `provisionUser`'s single-household rule.
- **Production is up to date:** all three migrations are applied, including
  `20261125061937_soft_delete_transactions` (25 Nov, direct connection). The
  temporary `.env.production.local` and its config were deleted after use.
- **Real bank exports live in `/imports/`** — gitignored, never committed.
  `imports/csv/` holds the 29 Nov three-format test set (7 accounts × CSV); the
  QIF and PDF directories were compared and can be deleted. The `.imports/`
  directory (25 Nov Westpac samples) has been removed. Never commit any of
  these files.
- **Production has 0 accounts and 0 categories.** Week 4 creates the six accounts
  from the structure in `docs/01-product-brief.md`.
- **SSH / git push:** the key `~/.ssh/id_ed25519` is passphrase-protected. After a
  reboot run `bash ~/unlock-ssh.sh` to load it (recipe in `AGENTS.md`).
