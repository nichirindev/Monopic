# App flows

All states use the same page and visual shell. Use explicit action labels alongside the numbered styling.

| State | Behavior |
| --- | --- |
| Start | Default to two people and one photo each. Explain the sequence and 24-hour lifetime. Show the grid as photos per person (rows) × people (columns); both settings are independent. |
| Capture | Show one square viewfinder and numbered photo slots. Start camera on request; offer upload even without camera permission. Show the exact square crop for each filled slot and allow retakes/replacements. Submit only when the assigned slots are full. Warn that a refresh loses unsubmitted photos. |
| Submit | Show how many photos will be shared with contributors and that the turn becomes final. Snapshot the submission, lock edits while pending, and retain it on a recoverable error. An uncertain response offers status recovery and retry with the same credentials; never silently advance or create a duplicate. |
| Handoff | Display the contributor's private return link separately from the invite. Explain which one to share and which one to save. The latest contributor and the creator see the active invite; an earlier guest sees progress only. Use copy controls with selectable text as a fallback. Announce copy success or failure. |
| Guest opens invite | Resolve the invite before requesting camera access. Show their turn number, fixed photo count, and deadline. A consumed invite cannot authorize another submission; offer the locally saved return link if present and valid. |
| Private return | Show `n of m people finished`, the deadline, and **Check status** while waiting. Check on page entry and when the page regains focus; no background timer or notifications are required. The creator can copy the current invite here. |
| Ready | Compose the collage on demand in the browser. Show a fitted preview and a **Download JPEG** action for every contributor, including after reopening their private link. Keep the link on screen. If media retrieval/export fails, provide retry; where the browser cannot directly save, let users open the generated image to use native save controls. At expiry, clear the app's preview and disable in-app saving. Files or image views already saved or opened outside the app are not revoked. |
| Invalid / expired / unavailable | Do not open the camera. Distinguish a known expired session, a used invite, and a transient network failure. For unknown links or sessions already purged, give a combined “Link unavailable or expired” state and a route to start again. |

Camera tracks stop on exit from capture, after submission and when the document is hidden; restarting requires an explicit action. Keep draft photos and generated previews in memory, and release media resources when replaced or no longer needed.

Keep the current device's return links and pending credentials by session and turn, until the server deadline, when storage is available. Store the pending creator's settings and the guest's invite context alongside their pending credential. Before a new session has a server deadline, expire pending credentials 24 hours after creation on the device. Remove expired entries on app entry/access; link expiry is enforced by the relay even if a closed browser hasn't run cleanup.

On the start screen, offer **Resume pending start** for a saved creator attempt (most recent first if there are several). On an invite link, check for a matching pending guest attempt before opening capture. In either case, use the saved return token to check status:

- If committed, open its return view and keep the saved private link.
- If status is unavailable, offer **Check again** and, for a creator or a still-active guest invite, **Retake photos to retry** with the same ID, setup and credentials. Explain that the original submission may still win. If the invite now says `invite_used`, check return status once more before showing a used-invite error.
- If expired, show the expired state. If the check fails transiently, keep the attempt and offer to retry the check.

Provide **Forget this device** on the current session to clear its local credentials without changing the relay session, and warn the user to save any return link first. If storage is unavailable, the flow works in the active tab; tell the user to save the return link before leaving. Unsubmitted photos are never restored after reload. A lost link on another device cannot be recovered.
