# Monopic

Monopic is an online photo booth for two or three people on separate devices. It puts matching photos side by side in one JPEG collage. No account is necessary.

**[Open Monopic](https://monopic.nichirin.me)**

## Make a collage

1. Select the number of people and the number of photos per person (one to four).
2. Take or upload your photos. Submit them, save your private link, then send the invite to the next person.
3. Each person submits the same number of photos. After the last person submits, open your private link and select **Download JPEG**.

For example, if two people take four photos each, the collage has four rows and two columns. Each row contains the photos with the same number.

Links expire 24 hours after the session starts. Share the invite, not your private link. If you reload the page before you submit, you lose your draft photos.

## Run locally

1. Install Node.js 24 and Rust with `rustup`.
2. Run `npm ci`. Copy `.dev.vars.example` to `.dev.vars`.
3. Generate a local secret. Set `INVITE_SECRET` in `.dev.vars` to the output. Do not commit this file.
   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
   ```
4. Run `npm run dev:full`. Open the local URL that Wrangler shows. To test an invite, open it in a different browser profile or a private window.

`npm run dev` starts only the user interface. Use `npm run dev:full` to test invites and downloads. Camera access requires HTTPS or a local loopback address such as `127.0.0.1`.

## Run the tests

```sh
npm run check
npm test
cargo test --locked --manifest-path geometry/Cargo.toml
npx playwright install chromium
npm run test:media
npm run test:e2e
```

The end-to-end test command builds the app and uses a temporary local D1 database.

## Cloudflare deployment

The live site is [monopic.nichirin.me](https://monopic.nichirin.me). Cloudflare Pages serves the site and API. D1 stores submitted photos. A scheduled Worker deletes expired sessions.

See the [deployment guide](relay/deployment.md) for setup and release checks. Before you change the app, read [state.md](state.md) and the [product requirements](spec/01-product.md).
