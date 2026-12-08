# Monopic — agent handoff ledger

**Read this file before implementation.** The local app, relay, and geometry are integrated. The first full handoff passed; independent review and release checks are in Q1. No Cloudflare deployment has been performed.

## Agreed decisions

- Two or three contributors, sequential turns. The creator chooses one to four photos **per person**, and guests get the same locked count.
- Camera-first with upload fallback; memory-only photo drafts; square color photos exported in a JPEG grid, one column per person and one row per shot number.
- One active bearer invite, creator resend, private return links, and asynchronous access through a temporary Cloudflare relay. Access ends 24 hours from session creation, with live-data purge and separate provider backup retention.
- Cloudflare Pages + Svelte, browser media APIs, Rust/WASM geometry, Pages Functions/D1 and a scheduled purge Worker.
- Visual source of truth: both PNGs in [`design-inspirations/`](design-inspirations/) and [`spec/06-ui-design.md`](spec/06-ui-design.md). Open all three before any frontend work.

## Working protocol

1. Read the selected ticket in [`spec/implementation-plan.md`](spec/implementation-plan.md) and its named specs. Check the blockers below. Claim one ticket by recording owner/session, branch/worktree, starting revision and `In progress` before editing.
2. The coordinating session owns ledger edits on the integration branch. For parallel work, use separate Git worktrees once there is a committed baseline and the ticket scopes are independent. Have the coordinator record ownership and evidence for each worktree; avoid merging simultaneous ledger drafts. Dependencies count as done once integrated and verified.
3. Before handing off, record the revision/PR, changed paths, criteria verified, commands and results, and any unresolved blocker or decision. Mark `Ready for review` with evidence; mark `Done` after acceptance and integration. Record spec changes in the relevant numbered file and link them here if they affect active tickets.
4. After the implementation tickets, start fresh independent reviewers per Q1. Link their test cases, visual evidence and the full-suite run here. Flag device/cloud checks that could not be run.

## Ticket ledger

| Ticket | Depends on | Status | Owner / branch | Evidence / blocker |
| --- | --- | --- | --- | --- |
| S0 — Open Monopic locally | — | Done | Coordinating session / master | `npm run check`, `npm test`, `npm run build` passed; visual checks in Q1 |
| B1 — Start and revisit a session | S0 | Ready for review | Relay agent / shared workspace | Pages Functions and D1; local creator flow passed |
| F1 — Prepare a turn | S0 | Ready for review | Media agent / shared workspace | Source validation, Rust crop/strip tests, browser upload parity |
| B2 — Pass and complete a turn | B1 | Ready for review | Relay agent / shared workspace | Three-person progression passed against local D1 |
| F2 — Start a shared collage and copy the invite | F1, B1 | Ready for review | Coordinating session / shared workspace | Creator handoff passed; retry and storage checks in Q1 |
| F3 — Join, contribute and hand off | F2, B2 | Ready for review | Coordinating session / shared workspace | Both guests reopened isolated return links |
| B3 — Retrieve results and retire sessions | B2 | Ready for review | Relay agent / shared workspace | Authorized frame reads passed; deploy and retention checks in Q1 |
| F4 — Return and download the finished result | F3, B3 | Ready for review | Coordinating session / shared workspace | Previous vertical export superseded by G3 |
| Q1 — Independent release verification | All implementation tickets | In progress | Fresh functional, design and reviewer agents | Local suite passed; preview, managed rate limiting and real devices still unverified |
| G1 — Relay accepts a full per-person turn | B1–B3 | Ready for review | Relay agent / shared workspace | Additive D1 migration; 12 protected frames and four cap-sized frames per write tested |
| G2 — Choose and capture matching photo counts | G1 contract | Ready for review | Coordinating session / shared workspace | Min/max captures and recovery with the original settings passed |
| G3 — Download the matching-shot grid | G1, G2 | Ready for review | Geometry agent / shared workspace | `2048 × 1024` and `3072 × 4096` downloads with pixel checks passed |

## Latest handoff

- Matching-photo grid: clean type checks and production build; 8 unit/relay tests, 4 Rust tests, 14 media browser tests and 7 Chromium end-to-end tests passed. Independent review checked 320 px setup and capture against the references and added [`tests/e2e/grid-mobile.spec.ts`](tests/e2e/grid-mobile.spec.ts). One Windows WebKit simulated-camera test skipped. `npm run dev:full` applies migration 0002. Legacy links retire after this upgrade; the migration does not delete their data before the normal purge.
- Grid review follow-up: the largest handoff and ready preview fit at 320 px; a 3-person, 2-photo collage passed decoded cell comparisons; guest count overrides and reuse of private or invite tokens are rejected. Type checks, relay tests, media tests and all seven journeys passed again.
- A clean `npm ci` passed in a disposable directory before the grid change; no dependencies changed for the grid.
- Functional tests: [`tests/e2e/challenger.spec.ts`](tests/e2e/challenger.spec.ts) covers lost responses, committed and uncommitted reload recovery, competing guests, local `429` retry with the original credentials, and recovery with clipboard and device storage denied.
- Independent visual evidence: `C:\Users\Ayush\AppData\Local\Temp\opencode\Monopic-Q1-Rerun` includes desktop and 320 px screenshots, keyboard/touch-emulation checks and crop/export comparison. Rerun verified camera focus retention, ready heading focus, inline copy feedback and mobile action ordering. The final follow-up places retention details after the sharing controls and shows a live viewfinder signal above the footer.
- Public release remains blocked on [preview and production setup](relay/deployment.md), hosted CPU and write-rate checks, and the physical mobile checks in Q1.
- Independent implementation review found no high-severity issues. Its follow-up removed JPEG re-validation from authenticated replays and tightened the hosted verification steps. Type checks, all 8 unit/relay tests, and all 6 Chromium journeys passed again.
- Baseline remains uncommitted. Agents work in disjoint files in the shared checkout; no Git worktrees created from the unborn branch.
