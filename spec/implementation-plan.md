# Monopic implementation plan

Read [`state.md`](../state.md) first. Every ticket ends in an observable task or API capability with acceptance checks at its normal entry point. **UI and relay work are separate tickets**, even when they support the same user journey. Use the published API contract as the seam. A UI ticket may exercise a real relay but does not change it; a relay ticket does not edit the UI. The first ticket establishes structure through a runnable start screen.

Read sets below use filenames relative to `spec/`. **Every frontend ticket, including S0, also requires `06-ui-design.md` and both PNGs in `design-inspirations/`.**

## S0 — Open Monopic locally · Frontend

- **Blockers:** none. **Read:** `01-product.md`, `05-architecture.md`, design set.
- Scaffold Vite/Svelte/TypeScript with the documented module boundaries, a lockfile, runnable commands and brief local setup instructions. Put the first real piece of the product in the shell: the Monopic start state and setup controls.
- **Accept:** a fresh checkout can install, run, type-check and build. Reference-led shell and selectors work at 320 px and desktop, by touch and keyboard. No dead capture button or empty architecture directories.

## B1 — Start and revisit a session · Backend

- **Blockers:** S0. **Read:** `01-product.md`, `03-media.md`, `04-relay.md`, `05-architecture.md`.
- Scaffold Pages Functions and D1 locally within a working creator API slice: commit turn one with frames and read back waiting status. Establish session auth, request limits and guarded writes using only this slice's needs.
- **Accept:** create a session and retrieve status with its original private token, including expiry and active next invite. Invalid input, missing/invalid credentials, malformed or oversized media and expired access follow the contract. Retry after a lost write response does not change stored frames or expiry. Concurrent creates for the same ID yield one session; an unrelated token cannot read it. Endpoint tests use local D1.
- Prove that a valid-dimension JPEG with a corrupt body fails before any turn is committed.

## F1 — Prepare a turn · Frontend

- **Blockers:** S0. **Read:** `01-product.md`, `02-flows.md`, `03-media.md`, `05-architecture.md`, design set.
- Build the creator's usable camera and upload flow, including the Rust/WASM geometry boundary and reusable capture UI. End at an exact preview of the turn, still local.
- **Accept:** user can fill each assigned slot from camera or upload, see the normalized crop, retake/replace individually, and get clear recovery from permission, file and camera errors. Setup changes with filled slots require confirmation. Camera shuts down as specified; no photos are persisted or uploaded. Build generates WASM; Rust unit tests and browser coverage exercise crop geometry, source orientation, alpha and input limits.
- A camera request that resolves after the user leaves or hides capture immediately stops the new stream.

## B2 — Pass and complete a turn · Backend

- **Blockers:** B1. **Read:** `01-product.md`, `02-flows.md`, `03-media.md`, `04-relay.md`, `05-architecture.md`.
- Resolve invites, atomically submit each guest batch, and expose the next handoff or ready status. Reuse B1's validation and storage boundary.
- **Accept:** for both two- and three-person sessions, only the active invite can submit, and progression follows the original setup. The creator and latest contributor can retrieve the active next invite. Racing guest submissions commit exactly one batch; an authenticated replay recovers status without advancing twice. A consumed invite grants no private status and returns `expired` after expiry while the record still exists. Tests prove that the last submit transitions to `ready` for saved return links without a next invite.

## F2 — Start a shared collage and copy the invite · Frontend

- **Blockers:** F1, B1. **Read:** `01-product.md`, `02-flows.md`, `04-relay.md`, `05-architecture.md`, design set.
- Submit the creator's prepared slots; display private return and guest invite links and waiting progress. Add the typed relay client and device credential handling through this real flow.
- **Accept:** submit once, see two clearly differentiated links and the server deadline, and reopen using the creator return link or locally saved access. Confirm meaning of submission and expiry before the write. Failure preserves the in-memory draft. After a lost response and reload, prove that a committed start is recovered and that a start that never committed can be completed once after recapture, with the same credentials. Clipboard fallback, forgetting this device, unavailable storage and stale/unavailable links follow `02-flows.md`.

## F3 — Join, contribute and hand off · Frontend

- **Blockers:** F2, B2. **Read:** `01-product.md`, `02-flows.md`, `03-media.md`, `04-relay.md`, design set.
- Open a guest invite, resolve the turn before requesting a camera, reuse capture, and submit/view the appropriate handoff or ready state.
- **Accept:** a clean second browser can open an invite, complete its fixed number of slots, submit, and reopen its own return link. In a three-person run, the middle guest can copy the third invite and the creator can resend it; after the final turn, the middle guest sees ready status without an invite. Used, invalid and expired invites never start the camera or enable another submit. After a lost response and reload, a committed guest sees their return view, an uncommitted active guest can recapture and retry, and a device that lost a concurrent invite claim sees the used state.

## B3 — Retrieve results and retire sessions · Backend

- **Blockers:** B2. **Read:** `01-product.md`, `03-media.md`, `04-relay.md`, `05-architecture.md`.
- Serve committed frame rows to ready contributors, and wire the scheduled D1 purge. Document relay deployment, limits and retention.
- **Accept:** all eligible return tokens can retrieve every correct frame only when ready. Test the implemented frame route with active and consumed invite tokens and strangers; none get bytes. Expiry denies access at the boundary independently of purge. Invoking the cron handler twice removes only expired sessions and frames and remains safe during active work. Endpoint and purge tests use local D1; deployment docs cover bindings, rate limit, cron, secrets and backup disclosure.

## F4 — Return and download the result · Frontend

- **Blockers:** F3, B3. **Read:** `01-product.md`, `02-flows.md`, `03-media.md`, `04-relay.md`, `05-architecture.md`, design set.
- Refresh progress on focus or request, build the ready preview and download from the protected frames.
- **Accept:** each contributor can close the app, reopen a return link after the last turn and download the JPEG. Preview and download use the same encoded blob without decoration. Failed frame retrieval or export can be retried; the save fallback and expired state work. Exercise the full-stack path against isolated local D1.

## G1 — Submit a matching full turn · Backend

- **Blockers:** B1–B3. **Read:** `01-product.md`, `03-media.md`, `04-relay.md`, `05-architecture.md`.
- **Accept:** creation sets one count from 1–4 and guests cannot change it. Four-photo turns commit atomically; count errors do not claim the invite. A ready three-person session can serve 12 protected frames in contributor/shot order. Migration preserves legacy data until its original purge deadline.

## G2 — Choose and capture matching counts · Frontend

- **Blockers:** G1 contract, F1–F3. **Read:** `01-product.md`, `02-flows.md`, `04-relay.md`, design set.
- **Accept:** creator choices cover 1–4 photos per person regardless of group size, default to 1, and display grid dimensions. Guests see exactly the same locked number of slots. An interrupted creator start restores the chosen settings.

## G3 — Download the matching-shot grid · Frontend

- **Blockers:** G1, G2, F4. **Read:** `01-product.md`, `03-media.md`, `04-relay.md`, `05-architecture.md`, design set.
- **Accept:** test minimum and maximum actual downloads and intermediate geometry. Each column belongs to a person and each row to a shot number; preview and download use the same `monopic-collage.jpg` encoding. Check that the largest grid fits on mobile without horizontal scrolling.

## Q1 — Independent release verification · Tests and review

- **Blockers:** S0 and all B/F/G tickets integrated. **Read:** `state.md`, this plan, all six numbered specs and both reference images.
- Start fresh subagents **after** integration. Give them the reviewed revision, the specs, and the acceptance criteria without the implementers' conclusions:
  - **Functional challenger:** independently write and run cases for async handoff from isolated browser contexts, photo count limits, authorization, conflicting writes, lost responses, expiry/purge, file validation and JPEG cell placement. Check decoded fixture pixels with tolerance rather than comparing golden JPEG bytes across engines.
  - **Design challenger:** independently capture desktop/mobile screenshots of start/capture, waiting and ready, compare with both references and check keyboard, touch, contrast, reduced motion and errors. Add repeatable checks where practical.
  - **Suite runner:** run install, type checks, Rust tests, JavaScript tests, production build and the full Playwright suite on the integrated revision. Record commands, environment, actual outcomes and any limits. Use local test data and fake/fixture cameras for repeatability; record real-device results separately.
- **Accept:** test cases map to ticket criteria; recorded results include screenshots and full-suite output. Fix failures in the owning frontend or backend ticket and have fresh reviewers rerun affected checks followed by the full suite. Public release requires the configured Cloudflare preview to demonstrate same-origin API, non-production D1 bindings and successful access from separate browser contexts. On real iOS Safari and Android Chrome, verify camera consent and fallback, hiding/reopening capture, and JPEG download or native save. Document any unmet criterion as a release blocker.
- Before public release, verify `Cache-Control: no-store` on relay responses, the app's no-referrer policy, and a deployed write-rate limit that returns `429` without creating a session. The client must keep retry credentials when rate-limited.
