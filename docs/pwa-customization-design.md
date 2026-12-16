# Per-user PWA customization

> Next Block design record. Screens, hostnames and implementation choices may have changed. See the [current guides](README.md).

## Problem

Each signed-in user needs their own installed app name and PNG icon. The current manifest, icons, and service-worker cache are shared static files, so overwriting them would leak one account's choices into another account on the same server or browser.

## Usage

The user opens Settings, enters an app name, chooses one square PNG, and saves. The browser creates 192px and 512px variants. The next install uses that name and icon. Resetting preferences restores the Next Block name and stock icons.

## Shape

`users.settings.appName` stores the small text preference. `user_pwa_icons` stores the two PNG blobs under the user's foreign key. `server/pwa.mjs` owns PNG validation, atomic saves, manifest generation, icon lookup, and the small client-facing state object. The HTTP layer only authenticates the request and writes the returned bytes or JSON.

The manifest and icon responses vary by the session cookie and use `no-store`. The service worker never caches them. Signed-out requests receive the stock manifest and icons, which keeps the login page installable without exposing another user's branding.

## Synthesis decision

The chosen design uses dynamic responses backed by per-user storage. It keeps one save action atomic and hides the storage and manifest rules behind `server/pwa.mjs`.

## Tradeoffs accepted

- We accept two stored PNG variants in exchange for meeting common 192px and 512px install requirements without adding a server image library.
- We accept that already installed apps may need reinstalling because browsers snapshot manifest metadata.
- We treat the uploaded image as a regular icon, not a maskable icon, because arbitrary artwork may not have a safe crop area.

## Alternatives considered

Storing a base64 icon in `users.settings` was rejected because it would bloat every bootstrap and settings read. Rewriting `public/manifest.webmanifest` and shared icon files was rejected because it cannot isolate users. A separate name-and-icon profile table was rejected because the app name already fits the existing settings model.

## Open questions and risks

- Will a browser refresh an existing installation's name and icon, or will that device require a reinstall?
- Should a later version add a maskable-icon editor with a visible safe-area preview?

## Next implementation step

Wire the authenticated save and reset routes to the settings card, then exercise two sessions to prove account isolation.
