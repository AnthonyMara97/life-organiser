# Life Organiser

A private, two-person household app: money, meals, groceries, chores, a shared
calendar and an exercise schedule in one place.

Built in public as a portfolio project and used daily by two people. The public
repository contains **no real household data** — only seed data for demos.

**Status:** Week 1 in progress. The scaffold builds, the date helpers are tested,
and the docs match the plan. Authentication and the database are next (as of
16 Nov 2026).

---

## What it will do

| Area | Phase | What it covers |
|---|---|---|
| Finances | 1 (first) | Accounts, transactions, categories, monthly budgets, bills, reports, CSV import |
| Calendar | 2 | Shared events, recurring appointments, who is where |
| Chores | 2 | Recurring tasks, rotation between two people, what is due |
| Meals | 3 | Recipes, weekly meal plan, "what are we having tonight" |
| Groceries | 3 | Shared list generated from the meal plan, grouped by aisle |
| Exercise | 4 | Weekly training schedule, sessions, adherence |
| AI capture | 4 | Photo or voice note in, structured entry out, confirm before saving |

## Stack at a glance

Next.js (App Router) · React · TypeScript · PostgreSQL · Prisma · Auth.js ·
Tailwind CSS · shadcn/ui · Vercel. Full reasoning in
[`docs/03-architecture.md`](docs/03-architecture.md).

## Documentation

Read in this order:

1. [`docs/01-product-brief.md`](docs/01-product-brief.md) — the problem, the users, goals and non-goals
2. [`docs/02-features.md`](docs/02-features.md) — every feature, prioritised
3. [`docs/03-architecture.md`](docs/03-architecture.md) — stack, data model, conventions
4. [`docs/04-roadmap.md`](docs/04-roadmap.md) — the 12-week build plan
5. [`docs/05-working-agreement.md`](docs/05-working-agreement.md) — how we build this together
6. [`docs/06-learning-log.md`](docs/06-learning-log.md) — concepts learned, for interview prep

`AGENTS.md` holds the standing instructions for AI assistants working in this
repository.

## Running it

For local testing, use a loopback PostgreSQL database with no query parameters
in `DATABASE_URL`. Set `AUTH_SECRET` in `.env.local` to a fresh random secret
(`openssl rand -hex 32`). Google credentials are not needed.

```bash
pnpm install --frozen-lockfile
cp -n .env.example .env.local   # set DATABASE_URL and AUTH_SECRET
pnpm exec prisma generate
pnpm exec prisma migrate deploy
pnpm db:seed:local
pnpm dev --hostname 127.0.0.1
```

Open `http://localhost:3000` and sign in as `tester` with the generated
`LOCAL_TEST_PASSWORD` from `.env.local`. The seed can be rerun without resetting
the password or duplicating the account. Local login is enabled only in
development with a loopback database and that password set; otherwise the app
uses the Google allowlist. Never use the local seed with household data.

### AI-assisted transfer review

Set `OPENCODE_GO_API_KEY` in `.env.local` to enable [OpenCode Go](https://opencode.ai/docs/go/) on the server.
Upload the accounts' CSVs together, open the import review, and start the AI pass.
This sends transaction evidence to the provider and uses subscription allowance, one request per candidate.
To avoid overage charges, turn off **Extra Usage** in your OpenCode workspace.
No key is needed for manual review.

In **Settings → AI review model**, choose the household's baseline decision model.
Jev 1.14 remains the default until you choose another. Settings reads the
[Go model catalogue](https://opencode.ai/docs/console/api/models/) so newly listed
compatible decision models can be selected without an app update. Saving a model
does not spend allowance or rerun a review; it applies to subsequent AI requests.

The score is an estimate, not a guarantee. Suggestions below **80%** need a
human check. An internal transfer also needs two consistent, opposite legs:
confidence in one row alone cannot settle the other. Review or change the
recommendations before finishing; running the AI does not post to the ledger.

For recurring transfers, the review checks the whole statement series so that
next week's payment isn't mistaken for this week's. A repeated amount alone
isn't enough: the accounts, references and posting pattern must corroborate the
exact pair. You can reassess unresolved AI suggestions without rerunning rows
you have already checked or edited. Reassessment uses your Go allowance.

## Privacy

- The repository is public; the **data is not**. Real transactions, receipts and
  calendar entries live only in the production database.
- `.env.local` is ignored by git. No keys, tokens or passwords are ever committed.
- Screenshots and demos use a fictional seed household ("Demo Household").
- Deployed sign-in uses the Google email allowlist; the local test account is development-only.
