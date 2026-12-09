# 07 — Session Handover

**Last updated:** 9 December 2026, end of the Week 6 session.
**Week 6 (mobile, PWA and polish) is complete.** No schema change, so no
migration; no new dependency.

> Position lives in `docs/00-status.md`. Read that first.

---

## 0. Start here

### 0.1 The next blocking decision

**Week 7's charting library.** The category breakdown chart was deferred from
Week 5 to Week 7 (reports), where "charting with a React library" was already
planned. Choosing the library is a new dependency, so it is the next blocking
decision. It should be put to Anthony in the standard shape before any Week 7
build.

### 0.2 What landed today (9 Dec)

- **Installable PWA.** `src/app/manifest.ts` (the manifest), `src/app/icon.svg`
  plus generated PNG icons (192, 512, maskable, apple-touch-icon), the
  apple-web-app metadata, and an install prompt (`beforeinstallprompt`) for
  Android/Chrome. iOS installs via Share → Add to Home Screen, which the apple
  metadata makes behave like an app. **No new dependency** — the icons come from
  a committed generator script (`scripts/generate-icons.mjs`) built on Node's
  built-in zlib.
- **Offline shell.** A hand-written `public/sw.js` — network-first page loads,
  cache-first for the immutable `/_next/static/` assets, and **never caches
  data / API / RSC**. `public/offline.html` is the branded fallback. The worker
  is registered by the install-prompt component.
- **Loading and error states everywhere.** One shared skeleton
  (`src/components/ui/loading-skeleton.tsx`) and one shared error component
  (`route-error.tsx`) now cover all seven screens; transactions and categories
  were refactored onto them, the other five gained them.
- **Mobile fix.** All form controls are 16px, so iOS Safari no longer zooms into
  a field on focus.

### 0.3 What was decided and left

- **No new decision (the settled list stays D1–D37).** Week 6 has no blocking
  decision of its own. Two user-visible choices were shown to Anthony rather
  than raised as decisions: the **icon is a white house on ink**, and **"offline"
  means the shell, not the data** — a household-scoped, database-backed app
  cannot read real transactions offline without a much larger build, and serving
  stale money would be worse than an honest "you're offline" page. Both are cheap
  to change (icon = one re-run of the script; offline scope = a change to the
  service-worker strategy).
- **No new dependency, no schema change, no migration.**

### 0.4 What remains

1. **Week 7 — reports** (spend by category, trends, top merchants, the deferred
   breakdown chart), gated on the charting-library decision.
2. Bills (W8), income allocation (W10), hardening (W11).
3. The amount check in the edit dialog (deferred, not forgotten).
4. Re-wipe the dev branch before any real use (rows predate the ranking fix).
5. Anthony to install the app on both phones and confirm the offline shell.

---

## 1. Working mode

Unchanged from `AGENTS.md`.

## 2. Where things stand

| Thing | State |
|---|---|
| PWA manifest + icons + install prompt | ✅ built, awaiting on-device install |
| Offline shell | ✅ network-first shell + branded offline page, data never cached |
| Loading / error states | ✅ all seven screens |
| Mobile pass | ✅ 16px controls; the shell has been mobile-first since Week 1 |
| Dark mode | ✅ follows the OS (D21); verified no hardcoded colours remain |
| Breakdown chart | ⏳ deferred to Week 7 |
| Deployment | ✅ pushed to `main` — auto-deploys; on-device install is the last check |

## 3. Next actions, in order

1. Install on both phones and confirm the offline shell.
2. Week 7 — reports, opened with the charting-library decision.

## 4. The machine, as it actually is

- **Dev database** (Neon `dev` branch): unchanged — 6 accounts, 156 imported
  rows (Oct–Nov 2026, uncategorised, predate the ranking fix), 48-category tree.
  Re-wipe before real use.
- **SSH / git push:** the agent socket `/tmp/ssh-agent.sock` died when WSL
  rebooted after 8 Dec; it was restarted and the key reloaded this session. The
  key is passphrase-protected — reload with `bash ~/unlock-ssh.sh` after any
  future reboot (recipe in `AGENTS.md`).
- A test clone exists at `~/repos/life-organiser-optc` — safe to delete.

## 5. What was actually done (9 Dec)

- `src/app/manifest.ts`, `src/app/icon.svg` — manifest + favicon mark.
- `scripts/generate-icons.mjs` — PNG encoder (no dependency); writes
  `public/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`,
  `apple-touch-icon.png`.
- `public/sw.js`, `public/offline.html` — conservative offline shell.
- `src/components/pwa/install-prompt.tsx` — install prompt + worker registration.
- `src/app/layout.tsx` — manifest / icon / apple-web-app / theme-color metadata.
- `src/components/ui/loading-skeleton.tsx`, `route-error.tsx` — shared states.
- `loading.tsx` + `error.tsx` for dashboard, budgets, accounts, import,
  import/review; transactions and categories refactored onto the shared pieces.
- Nine form components: controls 14px → 16px.

## 6. What to read, in what order

| File | Why |
|---|---|
| `docs/00-status.md` | Position, settled D1–D37, open questions |
| `AGENTS.md` | Standing rules |
| This file | Detail behind the status |
| `docs/04-roadmap.md` | Week 6 acceptance and what Week 7 holds |

## 7. The session's architectural concept

**A service worker is a network proxy that lives in the browser.** It sits
between every request the page makes and the network, deciding per-request what
to do. It can cache `/_next/static/` safely because those files are
content-addressed — the hash in their name means a cached copy is always exactly
what the page asked for — while the household's data is live and personal and
must never be served stale. That one distinction is the whole of the offline
shell: cache the shell, never the data.
