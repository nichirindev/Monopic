# Monopic — MVP

Monopic is a single-page web photo booth. Two or three people take turns adding photos from their own devices. The finished result is one downloadable collage; contributors can close the app between turns.

## Rules

- Select **2 or 3 people** and **1–4 photos per person**. The creator selects the count; every guest must take that same number. Show the grid dimensions before capturing. Changing setup after a draft photo requires confirmation before clearing the draft.
- Camera is the primary capture path; JPEG/PNG upload is always available. Retake or replace any photo before submitting. Each person submits their entire turn at once. Submitted photos and the chosen count are final.
- One active guest invite at a time. The previous contributor passes it on, and the creator can retrieve the active invite if a handoff stalls. Each contributor has their own private return link and can download once the collage is ready. No accounts or identity recovery.
- Session access ends **24 hours after the creator successfully starts the session**. Show the deadline before sharing and on return. Finished downloads are the user's own files. Live relay data is purged on an hourly schedule; provider recovery backups can retain copies temporarily.
- Retain photo colors. Every photo is an equal square. Preview the crop before submission. Each person gets a column in turn order; matching shot numbers sit side by side. Two people taking four photos produce **4 rows × 2 columns**. Export one edge-to-edge JPEG with no decoration, captions or branding.

## Scope

Mobile and desktop web served over HTTPS on Cloudflare Pages. Target current stable desktop Chrome, Edge, Firefox and Safari, plus iOS Safari and Android Chrome. Svelte UI, browser-native media APIs, Rust/WASM for crop and grid geometry, and a temporary Cloudflare relay for asynchronous sharing. Draft photos stay in memory; no uploads until the contributor submits. The relay stores only the normalized photos, not the original files or a rendered collage.

No public galleries, accounts, participant profiles, collage editor, filters, simultaneous turns, revocable invites, push notifications, or cloud archive.
