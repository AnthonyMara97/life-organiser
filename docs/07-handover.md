# 07 — Session Handover

**Last updated:** 15 December 2026, end of the Week 8 session.
**Week 8 (merchant detection & categorisation) is built and eyeballed on `dev`.**
Next: push, then deploy Week 8 to production on Anthony's go-ahead, then **Bills (Week 9)**.

> Position lives in `docs/00-status.md`. Read that first.

---

## 0. Start here

### 0.1 The next blocking actions (not decisions)

Week 8 is *built*, so the next session opens with three actions, not a design
decision:

1. **Push the local commits.** Two commits are ahead of `origin/main` (the
   build `8066944` and the env docs). See §4 — the push needs the SSH agent
   socket explicitly set, or it hangs on the passphrase prompt.
2. **Deploy Week 8 to production** — only on Anthony's go-ahead: apply the
   migration `20261215102536_add_merchant_rule` to the Neon `production` branch
   by hand, add `OPENCODE_API_KEY` to Vercel, then push `main` (auto-deploys).
3. **Register the free ABR GUID** for the ABN look-up (D42). Deferred 15 Dec —
   the ABR website was **down for maintenance**. Until the GUID is in `.env.local`
   the ABN look-up is a graceful no-op and Jev alone classifies (which is what
   the eyeball run measured, so nothing is broken).

### 0.2 What landed today (15 Dec)

- **`MerchantRule` table** (D39) — migration `20261215102536_add_merchant_rule`,
  applied to `dev` only. Keyed on a normalised merchant string (lowercase, trim,
  whitespace collapsed, punctuation + legal suffixes stripped — `src/lib/merchant.ts`).
- **The fallback chain** — exact rule (100%) → ABN look-up → Jev → human
  (`src/server/merchants.ts`). A rule is written only when a human confirms
  (the "remember" step); a bare Jev guess never becomes a rule.
- **Jev 1.14 via OpenCode Go** (`src/server/jev.ts`, D43) — no OpenRouter.
  Reached at `https://opencode.ai/inference/go/systemone/v1/systemone`, billed
  against the Go allowance ($0.042/M input, output free, zero retention).
- **The 80% gate** (D41) plus the transfer-like exception (D44): rows the
  deterministic matcher flags `incoming`/`outgoing` never auto-confirm on Jev's
  word alone — only a human-confirmed rule match does.
- **Review screen rewired** — every pending row is now either "categorised"
  (category + merchant) or "internal" (transfer), with Jev's guess pre-filled.
- **AiUsage tracking** — every Jev call writes model/tokens/cost/feature under
  the monthly cap (`src/server/ai.ts`).
- 128 tests (16 new in `tests/merchant.test.ts`); typecheck, lint, build clean.

### 0.3 What was decided (and why it matters)

- **D42** — enrichment is the free ABN Lookup API, whose *facts* feed Jev; web
  search deferred. Reverses D40's rejected "web search" alternative.
- **D43** — Jev via Anthony's Go subscription, not OpenRouter.
- **D44** — transfer-like rows never auto-confirm on Jev alone (caught the
  "TFR Westpac Bus → public transport" mis-reading in the eyeball run).
- **D39 kept** — a learned rule auto-confirms on match.

### 0.4 What remains

1. Push the local commits (see §4 for the SSH gotcha).
2. Deploy Week 8 to production (Anthony's go-ahead + the three steps in §0.1).
3. Register the ABR GUID; test the ABN look-up live; optionally enrich it with
   the entity-type follow-up (untested field names until the GUID lands).
4. Week 9 — Bills (FIN-6).
5. Income allocation (W10), hardening (W11), the amount check in the edit dialog.
6. Re-wipe the `dev` branch before any real use.

---

## 1. Working mode

Unchanged from `AGENTS.md`.

## 2. Where things stand

| Thing | State |
|---|---|
| Merchant system (rule table, chain, Jev, gate, review) | ✅ built, committed, eyeballed on `dev` |
| Jev 1.14 via OpenCode Go | ✅ live and verified (key in `.env.local`) |
| ABN look-up | ✅ code written — ⏳ inert until `ABR_GUID` (deferred: ABR site down) |
| Migration `20261215102536_add_merchant_rule` | ⏳ applied to `dev` only, not `production` |
| Deployment | ⏳ Week 8 not yet pushed/deployed |
| Bills | ⏳ Week 9 |

## 3. Next actions, in order

1. **Push** the two local commits (set `SSH_AUTH_SOCK` — see §4).
2. **Deploy Week 8** to production once Anthony says go (migration + Vercel
   `OPENCODE_API_KEY` + push).
3. **Register the ABR GUID**, drop it in `.env.local`, test the ABN look-up live.
4. **Bills (Week 9).**

## 4. The machine, as it actually is

- **Dev database** (Neon `dev` branch): 6 accounts, 156 imported rows (Oct–Nov
  2026, uncategorised, 36 transfer legs), 48-category tree, the new (empty)
  `MerchantRule` table, and ~230 `AiUsage` rows written by the two eyeball runs
  (harmless; re-wipe with the rest of `dev` before real use).
- **`OPENCODE_API_KEY`** (OpenCode Go) is in `.env.local` — needed for Jev.
  Production will need the same key in a Vercel env var.
- **`ABR_GUID`** is *not* set — the ABN look-up is a no-op until registered.
- **SSH / git push gotcha:** the agent socket is `/tmp/ssh-agent.sock`, but a
  fresh `wsl -e bash -lc '…'` shell does **not** inherit `SSH_AUTH_SOCK`, so a
  bare `git push` hangs on the passphrase prompt. Run
  `wsl -e bash -lc 'export SSH_AUTH_SOCK=/tmp/ssh-agent.sock && cd ~/repos/life-organiser && git push origin main'`
  (or the equivalent). The key dies on reboot — reload with `bash ~/unlock-ssh.sh`.
- A test clone exists at `~/repos/life-organiser-optc` — safe to delete.

## 5. What was actually done (15 Dec)

- `prisma/schema.prisma` + migration `20261215102536_add_merchant_rule` — the
  `MerchantRule` model (composite unique on `householdId` + `merchantKey`).
- `src/lib/merchant.ts` — `extractMerchant` and `normaliseMerchantKey` (pure).
- `src/lib/account-ref.ts` — `redactDescription` (masks 6+ digit runs before
  anything leaves the app).
- `src/server/jev.ts` — the System One decision client (Go gateway).
- `src/server/merchant-lookup.ts` — the ABN name-search look-up.
- `src/server/ai.ts` — `recordAiUsage`, the monthly cap, `estimateJevCostCents`.
- `src/server/merchants.ts` — the chain: `classifyMerchant`, rule access,
  `upsertMerchantRule`, `listMerchantRules`.
- `src/server/import.ts` — `classifyImportBatch` (the chain over a batch, with
  the D44 exception) and the extended `listImportReview`.
- `src/actions/import.ts` — classification on import; `finishImportReview`
  writes `MerchantRule` on `categorised` confirmations.
- `src/components/import/review-screen.tsx` + `src/app/(app)/import/review/page.tsx`
  — category + merchant review.
- `src/lib/validation/import.ts` — the new review decision shape.
- `tests/merchant.test.ts` — 16 tests for extraction/normalisation/redaction.
- `docs/00-status.md`, `docs/03-architecture.md` — D42–D44 recorded; `.env.example`
  documents the new env vars.

## 6. What to read, in what order

| File | Why |
|---|---|
| `docs/00-status.md` | Position, settled D1–D44, housekeeping |
| `AGENTS.md` | Standing rules |
| This file | Detail behind the status |
| `docs/03-architecture.md` §12 | D39–D44 with full reasoning |
| `docs/reference/csv-import-findings.md` | The real-export evidence behind the merchant design |
| `src/server/merchants.ts` + `src/server/import.ts` | The chain and its integration |

## 7. The session's architectural concept

**Detect → confirm → remember, with the model as an advisor, never the decider.**
The deterministic transfer matcher (D33/D34) and a hand-written merchant
extractor do the cheap, auditable work; Jev (D41) is consulted for the hard
judgement call (which category) and its *calibrated* confidence is the gate. The
model's word only ever auto-confirms a row it is very sure about, and never one
that looks like a transfer; everything a human confirms becomes a permanent,
editable `MerchantRule`, so the model's role shrinks as the household teaches the
system. Privacy is structural: the raw narrative never leaves the app — digit-runs
are redacted, and only the probability, threshold and a request id are logged.
