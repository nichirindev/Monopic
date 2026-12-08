# Monopic UI — a film instrument

The interface should read like a camera faceplate crossed with a photographic contact sheet: matte black, sharp white typography, thin alignment rules, and a hot red-orange signal. The live viewfinder, draft frames or completed collage is always the visual subject of its state.

## Reference translation

| Reference | Visual patterns to carry into Monopic |
| --- | --- |
| [M‑Mode hero](../design-inspirations/Screenshot%202026-12-08%20195019.png) | A slim utility masthead above a hairline grid; giant uppercase white display type anchored bottom-left; tiny technical annotations; a large central camera image against substantial black space; a red-orange horizontal telemetry band; circular shutter/registration marks and tiny ruler ticks. Use the viewport as the camera body, with Monopic's own masthead, oversized start-state wordmark, real progress data in the band, and a centered square viewfinder. |
| [M‑Mode working parts](../design-inspirations/Screenshot%202026-12-08%20195029.png) | Broad columns enclosed by fine rules; numbered headers; one solid orange panel between two charcoal panes; low-contrast graph-paper diagrams; sparse grain and small captions. Use this rhythm for setup, viewfinder and frame queue at wide sizes; use dark framed modules with one orange focal surface. Reuse their shared header/rule/caption alignment in waiting and export states. |

Use original geometric artwork, Monopic branding and microcopy. Skip M‑Mode’s marks, image assets, Japanese ornament, handset mockup and camera settings this app doesn't expose. Make a technical label describe a real state: `01 / CAPTURE`, `02 / HANDOFF`, `03 / COLLAGE`, `FRAME 02 / 04`.

## Color and type

| Token | Value | Use |
| --- | --- | --- |
| Canvas | `#0B0B0B` | Page and deep shadows |
| Panel | `#161616` | Flat bordered regions |
| Ink | `#F1F1EF` | Primary type and icons |
| Muted | `#A7A7A3` | Captions and metadata |
| Hairline | `#393939` | Decorative rules and grids |
| Control line | `#7C7C77` | Functional input and button boundaries |
| Signal | `#FF4A1A` | Primary action or active telemetry surface; canvas-colored text on it |

Use the orange as one dominant focal surface per state. If the status band takes the orange fill, place its primary action inside it or use a quiet outlined action elsewhere. Use visible text, outline or icons as well as color for progress, errors and selection. Keep monospace links underlined when inline; use a high-contrast two-tone focus outline that works against both black and orange.

- Wordmark and main headings: `Arial, Helvetica, sans-serif`, bold uppercase, compact tracking (`-0.04em`) and tight leading (`0.95–1.05`). Scale the start wordmark to fit its track (about 36–70 px in the three-column layout); use smaller later headings so the image stays dominant.
- Labels, counts and buttons: `ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace`. Use 12–13 px upright uppercase for short labels, `0.05em` tracking and tabular numbers; 14–16 px for actions. Use 16 px sentence case with roughly `1.5` line height for readable help and error copy. Use system fonts without remote requests.

## Layout and components

- Use a thin masthead with an original Monopic mark, wordmark and short `PHOTO GRID / WEB BOOTH` label. Frame the workspace with a hairline top rule and 1 px dividers. Use a 4/8 px spacing rhythm, 16 px page gutters on mobile, and up to 48 px on wide screens; cap the workspace around 1440 px. Keep panel corners square or lightly softened (up to 4 px).
- From 1024 px, use utility / image / frame-queue columns (roughly `1 : 2 : 1`). The central column dominates and media controls sit close to it. Below that, use a single flow: context/setup, image, capture controls, frame queue, next step. At 320 px there is no horizontal scrolling. Let the finished collage fit without clipping whether tall or wide; the downloaded file always retains full dimensions.
- **Viewfinder:** 1:1 inside a fine outline, with safe-area corner marks as decoration and an external live/status label. Idle uses a sparse grid and aperture/registration geometry. Draft thumbnails are numbered in actual export order within that turn; show clear `Empty`, `Ready` and current-selection states. Don't overlay decoration on a crop preview.
- **Controls:** round shutter with a distinct double-ring silhouette and visible “Take photo” label; filled orange pill for the dominant submit/share/download action when the status band is quiet; dark outline for secondary buttons; fitted, native-labeled selectors. Use descriptive labels instead of icon-only affordances. Give links a selectable display and separate “Copy invite” and “Copy private link” buttons.
- **Status band and panels:** a rectangular band with tabular progress and a short actionable message. Use thin-rule panels for setup, handoff, waiting, result and errors, each headed by a small numbered section label. Preserve the shell and visual hierarchy when transitioning between these states.
- **Illustration and texture:** use an original grid, corner targets, or tiny contact-sheet diagrams on idle/empty surfaces only. Use faint, static monochrome grain at about 3% opacity on broad decorative surfaces; never place it on controls, live media, photos or export. No gradients, glossy cards, generic stock illustrations, oversized shadow or fake telemetry.

## Motion and interaction rules

- Reference screenshots are stills. For Monopic, use 120–180 ms opacity/short position transitions for reveal and feedback; avoid cursor trails, animated scanlines, flashes, parallax and auto-scrolling.
- For filled primary buttons and the shutter, add gentle magnetic hover only on fine pointers: up to 4 px of visual movement toward the pointer, with a fixed hit box and focus ring. Reset on pointer leave, blur or press. No movement on touch, keyboard focus or `prefers-reduced-motion: reduce`; reduced motion also removes decorative transitions. Busy actions keep their position and label context.
- Use semantic controls, visible keyboard focus, and at least 44 × 44 CSS px interactive targets. Announce progress/copy updates without moving focus; focus the state heading when the main workflow changes. Meet WCAG AA contrast for text and functional control boundaries; hairline grid marks are decorative.

## Review

Compare the start/capture, handoff or waiting, and ready states with both references at desktop and mobile widths. The “squint test” should show a mostly black ruled workspace, one orange focal surface and one clear image focal point. Verify mobile reflow, keyboard and touch paths, reduced motion, actual crop parity, and an undecorated export. Store visual evidence with the ticket or link it from `state.md`.
