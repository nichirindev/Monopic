# Monopic

A single-page photo booth for two or three people. Everyone takes the same one to four photos; the collage puts matching shots side by side. See [state.md](state.md) before implementation and [the spec](spec/01-product.md) for scope.

## Run locally

1. Install Node 24 and Rust via `rustup`. The pinned Rust toolchain installs the browser WASM target.
2. Run `npm ci`. Copy `.dev.vars.example` to `.dev.vars` and replace the example value with a local secret. Generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`.
3. Run `npm run dev:full` and open Wrangler's loopback URL. Use separate browser profiles or an incognito window to simulate contributors. `npm run dev` serves the UI with hot reload only; network actions need the full-stack server. Camera access requires HTTPS or loopback.

Run `npm run check`, `npm test`, `cargo test --locked --manifest-path geometry/Cargo.toml`, and `npm run build`. For browser tests, install Chromium with `npx playwright install chromium`, then run `npm run test:media` and `npm run test:e2e`. The media suite uses a simulated camera. The E2E command builds the app and starts Pages with a disposable migrated D1 database.

## Cloudflare deployment

Follow [relay deployment](relay/deployment.md) for the separate D1 bindings, Pages secret, private scheduled Worker, and managed rate-limit gate. Before public release, run the preview handoff and real mobile camera/save checks in [Q1](spec/implementation-plan.md#q1--independent-release-verification--tests-and-review).
