# 00 — Status

> **Read this first.** One page: where the project is, what is settled, what is
> open. Everything else in `docs/` is reference. Rewritten at the close of every
> session, alongside `07-handover.md`.
>
> If you cannot state POSITION in one line after reading this, read
> `04-roadmap.md` before you say anything.

---

**POSITION:** Week 8 (merchant detection & categorisation) **built and eyeballed
on the `dev` branch** — the `MerchantRule` table (D39), the fallback chain
(exact rule → ABN look-up → Jev → human, D41–D42), Jev 1.14 reached through the
OpenCode Go gateway (D43, no OpenRouter), and the 80% gate with the
transfer-like exception (D44). The eyeball run over the 156 dev rows
auto-confirmed 26 of 116 non-transfer rows — all correct bar one borderline
person-payment — and left 90 in `needs_review` with Jev's guess pre-filled; the
"TFR Westpac Bus → public transport" mis-reading was caught and fixed.
**Deployed to production 17 Dec** — migration `20261215102536_add_merchant_rule`
applied to Neon `production` by hand, `OPENCODE_API_KEY` added to Vercel
(Production-only, D22), and `main` pushed (auto-deploys). **Bills is Week 9.**
128 tests pass; typecheck, lint and build are clean.

**Deployed at:** `https://life-organiser-eight.vercel.app` (auto-deploys from
`main`; production data on the Neon `production` branch).

| | |
|---|---|
| **Done** | Database on Neon (19 Nov) · Auth.js + allowlist (20 Nov) · `User` provisioning (21 Nov) · separate `dev` data branch (23 Nov) · app shell closed against XC-3 (23 Nov) · **deployed and signed in from a phone (23 Nov)** · **two-person allowlist test (24 Nov)** · **Phase 1 finance schema + production migration (24 Nov)** · **transactions list (24 Nov)** · **quick-add expense form (24 Nov)** · **edit/delete with a 10-second undo, soft delete (25 Nov)** · **categories with archive (25 Nov)** · **filters — account, category, status, text (25 Nov)** · **mentor review access (25 Nov)** · **Week 3 deployed to production (25 Nov)** · **six-account structure recorded + business account settled (25 Nov)** · **real-export import investigation (25 Nov)** · **import format settled on CSV (29 Nov)** · **FIN-8 first slice — parser, dedupe, accounts, review screen (29 Nov)** · **transfer detection rebuilt — hashed refs, ranked matching (1 Dec)** · **Week 4 dashboard — month in/out/net, recent activity, uncategorised count, transfer pairs, computed account balances, shared month selector (3 Dec)** · **Week 4 deployed to production — migration `20261129042311` applied and app verified (3 Dec)** · **FIN-8 balance check — statement verified against itself, warns never blocks (8 Dec)** · **Week 5 budgets — month creation, copy-last-month, lines + progress bars, unbudgeted, roll-up (8 Dec)** · **Week 6 PWA — manifest, icon, install prompt, offline shell; loading/error states on every screen; 16px form controls (9 Dec)** · **Week 7 reports — spend by category + breakdown chart, six-month trend, month-over-month; top merchants deferred to the W8 merchant system (10 Dec)** · **Week 8 merchant system — `MerchantRule` table + migration, fallback chain (rule → ABN look-up → Jev → human), Jev 1.14 via the OpenCode Go gateway (no OpenRouter), 80% gate with the transfer-like exception, review screen wired for category + merchant, eyeball run over the 156 dev rows (15 Dec)** · **Week 8 deployed to production (17 Dec)** |
| **In progress** | — |
| **Not started** | Bills (W9) · income allocation (W10) · hardening (W11) · The amount check (deferred to the edit dialog) · Top merchants (FIN-7 remainder, gated on the merchant system) |
| **Unverified** | The quick-add form on the deployed app (production has no accounts or categories yet, so it shows the setup note) · edit/delete on the deployed app for the same reason — both were verified locally against `dev` · the ranking fix (the dev re-test predates it — re-import to confirm) · the PWA install and offline shell on a real phone · the reports charts against categorised data (the `dev` branch is uncategorised, so the two category charts show empty states; only the six-month trend draws) |

## Awaiting decision

Nothing is awaiting a decision. The three Week 8 items left open last session
were settled this session and recorded:

1. *(Resolved 15 Dec — D42.)* The enrichment source is the **ABN Lookup API**
   (free, official registry), whose findings feed Jev rather than decide on
   their own; a general web-search fallback is deferred unless ABN coverage
   proves thin.
2. *(Resolved 15 Dec — eyeballed, not measured.)* The 80% gate was eyeballed
   over the 156 dev rows instead of measured against labels: 26 of 116
   non-transfer rows auto-confirmed (all correct bar one borderline
   person-payment), 90 stayed `needs_review`. The "TFR Westpac Bus → public
   transport" mis-reading drove D44.
3. *(Resolved 15 Dec — kept D39.)* A learned `MerchantRule` auto-confirms on
   match, consistent with the ≥80% gate.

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
| D42 | The merchant-enrichment source is a fact look-up — the ABN Lookup API (free, official) — whose findings feed Jev, never decide on their own; a web-search fallback is deferred |
| D43 | Jev is reached through the OpenCode Go subscription (same `jev-1.14`, same calibrated confidence, same 80% gate), not OpenRouter — only the transport changes |
| D44 | Transfer-like rows (`incoming`/`outgoing`) never auto-confirm on Jev's word alone — only a human-confirmed rule match confirms them |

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
- **Production is up to date** with all five migrations, including
  `20261215102536_add_merchant_rule` applied to the `production` branch by hand
  on 17 Dec (direct connection). The temporary `.env.production.local` and its
  config were deleted after use.
- **`OPENCODE_API_KEY` (OpenCode Go)** is in `.env.local` — Jev 1.14 runs
  through the Go gateway (D43) and bills against the Go allowance. The same key
  is now set in Vercel (Production-only, D22).
- **`.env.local` now also holds `DATABASE_URL_PROD`** — the `production` branch's
  direct (unpooled) connection string, used for `prisma migrate deploy` against
  production.
- **`ABR_GUID` is not registered yet** — the ABN look-up (D42) is a graceful
  no-op until the free ABR web-services registration emails a GUID. Registration
  is **temporarily suspended** ("check back in a few days", 17 Dec); the site
  itself is operational. Decided 17 Dec: wait for the GUID rather than loading
  the bulk extract into Neon. Until then Jev alone classifies.
- **The `dev` branch now carries ~230 `AiUsage` rows** from the two eyeball
  runs (correct usage tracking, harmless — re-wipe with the rest of `dev`
  before real use).
- **Real bank exports live in `/imports/`** — gitignored, never committed.
  `imports/csv/` holds the 29 Nov three-format test set (7 accounts × CSV); the
  QIF and PDF directories were compared and can be deleted. The `.imports/`
  directory (25 Nov Westpac samples) has been removed. Never commit any of
  these files.
- **Production has 0 accounts and 0 categories.** Week 4 creates the six accounts
  from the structure in `docs/01-product-brief.md`.
- **SSH / git push:** the key `~/.ssh/id_ed25519` is passphrase-protected. After a
  reboot run `bash ~/unlock-ssh.sh` to load it (recipe in `AGENTS.md`).
