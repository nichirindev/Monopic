# Monopic relay setup

## Local development

With the repository's Node and Rust toolchains installed, run `npm ci` and create a root `.dev.vars` file containing `INVITE_SECRET="monopic-local-development-only"`. From the project root:

```sh
npm run build
npx wrangler d1 migrations apply DB --local --force
npx wrangler pages dev dist --ip 127.0.0.1
```

Open `http://127.0.0.1:8788`. Pages serves the UI and API from the same origin. Local D1 persists in `.wrangler/state`. To use another state directory, pass the same `--persist-to PATH` to both Wrangler commands. For isolated relay tests, run `npx tsc -p relay/tsconfig.json` and `node --test relay/sessions.test.mjs`. The suite builds the real Pages Functions and purge Worker and uses a disposable local D1 database.

Migration `0002_grid_sessions.sql` adds the per-person photo layout without changing or deleting existing rows. Apply migrations before starting or deploying the new Pages app and purge Worker. The new API returns `404 unavailable` for old return and invite links; those sessions cannot be resumed. Their IDs stay reserved until the normal hourly purge deletes them at or after their original expiry. There is no need to reset local D1.

## Cloudflare preview

1. Create independent D1 databases (`npx wrangler d1 create monopic-preview` and `npx wrangler d1 create monopic`). Replace the placeholder database IDs in both Wrangler files. In each environment, Pages and its purge Worker must bind the **same** D1 database as `DB`. Preview must never bind the production database.
2. Enable the [Pages preview Access policy](https://developers.cloudflare.com/pages/configuration/preview-deployments/#customize-preview-deployments-access) before uploading a usable preview. Limit it to named testers. Verify in a signed-out browser that both the branch alias and its unique deployment URL are protected, including `/api/sessions/...`.
3. In Pages **Settings → Variables and Secrets**, add `INVITE_SECRET` as an encrypted Preview secret. Generate at least 32 random bytes (e.g. `openssl rand -base64 32`). Keep it stable for at least the 24-hour session lifetime; rotating it invalidates all existing invites. Signatures also bind the session expiry, so reusing a UUID after purge does not reactivate an earlier invite.
4. Build the app and deploy the preview from a non-production branch:

   ```sh
   npx wrangler d1 migrations apply DB --env preview --remote
   npx wrangler deploy --config relay/wrangler.toml --env preview
   npm run build
   npx wrangler pages deploy dist --project-name monopic --branch relay-preview
   ```

5. Confirm the live preview’s `DB` binding shows the preview database ID, not the production ID. Across clean browser contexts, complete a three-person session with four near-cap JPEGs per write, including progressive JPEGs, and retrieve all 12 frames in contributor order. Do this against the intended Pages plan. Full JPEG decoding can exceed the Workers Free CPU allowance; use Workers Paid if needed and make successful worst-case preview writes a release gate.

## Public deployment gate

1. Add a Cloudflare-proxied Pages custom domain and set only its hostname as `PUBLIC_HOST` under `[env.production.vars]` in `wrangler.toml`. The production API rejects all other hostnames, including the direct `pages.dev` endpoints, before any work. Optionally redirect the canonical `pages.dev` site to the custom domain for visitors; keep preview hostnames behind Access. Add a distinct encrypted production `INVITE_SECRET` in the dashboard.
2. In the custom domain's Cloudflare zone, configure a [managed WAF rate limiting rule](https://developers.cloudflare.com/waf/rate-limiting-rules/) for relay writes:

   ```text
   (http.request.method eq "PUT" and starts_with(http.request.uri.path, "/api/sessions/"))
   ```

    Start at **5 requests per 10 seconds per source IP**, action **Block** with HTTP **429**, timeout **10 seconds**. This method-specific expression needs a WAF plan that supports Method (Business or higher); on lower plans use the path-only expression to cover all relay requests and tune the threshold for normal reads, including a batch of 12 frame requests plus status reads. Keep the WAF guard active before accepting public traffic; Wrangler local development does not enforce it.
3. Use the production branch configured on the Pages project (`main` in this example):

   ```sh
   npx wrangler d1 migrations apply DB --remote
   npx wrangler deploy --config relay/wrangler.toml
   npm run build
   npx wrangler pages deploy dist --project-name monopic --branch main
   ```

4. Create a disposable session on the custom domain. With its exact ID and creator bearer, read it on the custom domain (`200`) and again on the direct production `pages.dev` hostname (`404 unavailable`, without following redirects). An unknown session would give a false pass. Burst-test with fresh disposable IDs: a blocked write must return `429`, leave no row in D1, and leave the browser draft and retry credentials intact.
5. Check that both purge deployments have the hourly `0 * * * *` UTC trigger, correct D1 binding and no public routes. Verify a scheduled run removes expired rows while active sessions still work.

## Data and limits

- API access ends 24 hours after creation. Hourly purge deletes expired rows and frame blobs from the live database; scheduled execution can be delayed. [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) can still retain recoverable data for the provider's plan window (currently 7 days on Workers Free or 30 days on Workers Paid). Disclose that separately from live access.
- The relay stores session metadata separately from contributor turns. Each turn row stores a return-token digest and up to four 384 KiB frame blobs (1.5 MiB total, below D1’s 2,000,000-byte row limit). Each write is limited to 2 MiB including multipart overhead. Baseline and progressive 1024 × 1024 JPEGs must decode with `jpeg-js` strict mode. It bounds decoded size and memory and rejects uploads over 32 scans; unusually elaborate progressive scan scripts outside this limit are unsupported.
- Keep API responses uncached and the app's referrer policy set to `no-referrer`. Avoid analytics and any request-header or body logging that could copy tokens or photo data.
