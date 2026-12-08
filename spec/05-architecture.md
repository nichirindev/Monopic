# Architecture and agent context

Deploy a Vite/Svelte/TypeScript single-page app and same-origin Pages Functions to Cloudflare Pages. An hourly Cloudflare Worker runs the D1 purge. No application server to operate.

| Location | Deep module and boundary |
| --- | --- |
| `src/` | App shell owns page state, capture, turn handoff and export UI. Put relay requests and local credential persistence behind a small typed client; Svelte components do not build auth requests or read storage directly. |
| `src/lib/media/` | Owns media I/O and resources. Exposes operations for opening/stopping a camera, making a normalized photo and composing a collage. UI does not implement crop or canvas rendering. |
| `geometry/` | Rust crate with pure square crop and grid layout operations exposed to WASM. No browser, storage or network logic. Commit Rust sources and build WASM from them. |
| `functions/api/`, `relay/` | Thin Pages route adapters call a session module that owns validation, authorization, progression and D1 operations. The purge Worker shares the database schema and expiry rule. Keep migrations in `relay/migrations/`. No relay storage access in UI. |
| `tests/` | Browser journeys and cross-surface fixtures. Put focused module tests next to code when supported by the runner. |

Use browser APIs for media, clipboard and downloads. Keep production dependencies limited to the app/toolchain and Rust bindings needed for the WASM boundary. Commit dependency locks, pin the build toolchain and document local HTTPS constraints and build/deployment commands. Provide `npm ci`, `npm run dev`, `npm run check`, `npm test`, `npm run build`, `cargo test --manifest-path geometry/Cargo.toml`, and `npm run test:e2e` as their corresponding tickets land. The E2E script owns local relay setup and uses isolated disposable data; the build includes WASM generation and compiles the app.

## Reading order

1. **`state.md`**: active work, blockers, evidence and handoff.
2. **`spec/implementation-plan.md`**: the selected ticket and its dependency/acceptance contract.
3. **Only the specs named by the ticket**: durable product and interface rules. Every frontend agent also opens both screenshots and `spec/06-ui-design.md` before implementing.
4. **Source and tests at the ticket boundary**: keep discoveries affecting future work in the spec or ledger, not in chat history. Treat the original brief as context; the numbered specs capture agreed decisions.
