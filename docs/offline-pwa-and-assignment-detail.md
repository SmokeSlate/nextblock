# Offline PWA and assignment detail

> Next Block design record. Screens, hostnames and implementation choices may have changed. See the [current guides](README.md).

## Problem

Next Block already precaches its public shell and offers an opt-in, 24-hour schedule snapshot in `localStorage`, but that snapshot deliberately omits assignments and lunch. The new shape must make the schedule, visible assignments, and lunch menus readable offline without caching authenticated API responses, tokens, email addresses, classmates, or personal tasks. Separately, beta users need a richer assignment view without changing the production assignment interaction yet.

## Usage (caller's view)

After a user enables **Save schedule, assignments & lunch**, a successful bootstrap refresh writes one restricted snapshot through the service worker. On a later offline launch, the app asks the service worker for that snapshot and restores the three supported views for up to 24 hours. Signing out, resetting preferences, deleting the account, or disabling the setting clears it.

The planner continues to call `renderPlanner()`. In production, assignment details open in the existing dialog. When `data.beta` is true, selecting an assignment sets the planner's selected assignment and renders a dedicated detail surface with the title, course, due date, description, current state, and learning-system action.

## Shape

`public/core/offline-data.js` owns the offline domain schema. `createOfflineSnapshot()` copies only the fields required by schedule, assignments, and lunch, while `restoreOfflineSnapshot()` validates the version and 24-hour lifetime and returns the client data shape. The interface is intentionally two functions: callers do not coordinate field filtering, expiry, or reconstruction themselves. This is a deep boundary because the privacy policy and compatibility rules remain hidden behind it.

`public/sw.js` owns persistence. It continues to ignore `/api/*` and `/auth/*` fetches. A small message protocol saves, reads, or clears one opaque response in a separate private Cache Storage namespace. The service worker does not understand assignment fields and cannot accidentally turn an API response into an offline response.

`public/app.js` owns consent and presentation. It keeps only the consent bit in `localStorage`, sends snapshots to the worker after successful refreshes, and asks the worker for data only after a network bootstrap fails. Assignment-detail selection remains ephemeral client state and is gated by the server-provided `data.beta` flag.

## Synthesis decision

The selected design uses explicit service-worker message storage rather than request caching. The unavailable `arena` skill was replaced with a direct comparison of two structurally different candidates. This candidate preserves the existing privacy boundary and makes service-worker ownership visible in one place. The beta detail surface borrows the existing planner's assignment lookup and completion rules instead of introducing another data route.

## Tradeoffs accepted

- We accept a single current-device snapshot in exchange for a simple, auditable clear-on-sign-out privacy model.
- We accept a 24-hour offline limit in exchange for bounded stale school information.
- We accept that offline assignments are read-only in exchange for never queuing mutations that could conflict with Classroom or Canvas.
- We accept an app-owned detail surface rather than copying Google Classroom exactly, so Next Block remains honest about what it can view and change.

## Alternatives considered

An IndexedDB repository owned by the page was the main alternative. It would hide structured storage well, but it leaves the service worker responsible only for the shell and splits offline lifecycle policy between two owners. The explicit worker cache provides a smaller public surface—save, read, clear—and hides persistence without exposing query or migration details to the caller.

A cache-first `/api/bootstrap` strategy was rejected because it would store the full authenticated response, including fields that are not needed offline, and would couple privacy to request-cache behavior.

## Open questions and risks

- Will users understand that enabling offline access stores assignment descriptions on the device? The setting and privacy notice must say so directly.
- Could a shared-device user see the prior user's snapshot? Yes, until it expires or is cleared, so the existing shared-device warning remains prominent and sign-out must await deletion.
- Will long assignment descriptions overwhelm small screens? The beta layout must be checked at phone and desktop widths.

## Next implementation step

Build and test the restricted snapshot module and service-worker message lifecycle before changing the planner UI.
