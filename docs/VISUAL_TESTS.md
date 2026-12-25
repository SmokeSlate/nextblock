# Visual regression checks

Run from the repository root with the locked npm dependencies and Playwright Chromium installed. Use the same OS, fonts and browser build on both sides. Set `CHROMIUM` to an explicit executable if needed. The manifest checks platform, architecture and browser version.

## Compare against a reviewed revision

Run one command at a time per target in each checkout. Updates and comparisons share the same capture directory. An overlapping run can replace a screenshot before the update copies it into the baseline. If an update stops during the copy, repeat it on the reviewed revision before comparing.

1. On a known good revision run `npm run visual:update`. If you already have edits or the base predates the suite, use the separate reference workflow below.
2. Run `npm run test:visual` after editing. It exits nonzero on changed, resized, missing or removed cases. A missing baseline or render error stops the run. Check the exit status before relying on an earlier report.
3. Open `test-results/visual/web/index.html` locally. Failures appear first. Expand a case and click an image for full resolution. Pink marks changed pixels. Exact counts and limits are in `results.json`.
4. Review intentional changes before running `npm run visual:update` again. This replaces the local baseline.

To run the current capture code against a trusted local checkout, use `npm run visual:update -- --reference ../nextblock-base`. The runner imports that directory's server code and renders its assets. For a clean base from Git, use a fresh directory under the ignored results tree so Node can resolve the installed dependencies.

```sh
mkdir -p test-results/visual/base
git archive -o test-results/visual/base.tar origin/main public server config docs/site google-apps-script package.json
tar -xf test-results/visual/base.tar -C test-results/visual/base
npm run visual:update -- --reference test-results/visual/base
npm run test:visual
```

Pin a commit in place of `origin/main` to repeat a particular comparison. If the base lacks a required route or selector, review the new screen before recording a new reference.

`npm run visual:probe` changes the demo button in an isolated browser page, then restores it. It succeeds only if the changed case fails comparison and the restored case passes. Its report under `test-results/visual/probe/` should show one intentional failure.

## What the suite covers

The JPEG gallery and visual checks share `tests/browser/gallery.mjs`. Use `npm run test:screenshots` and the PR gallery for full-page review. The pixel checks capture the initial viewport, including the app's own scroll containers. They run separately from `npm test` and produce no tracked images.

| Viewport | System appearance | Main layout choices |
| --- | --- | --- |
| 390 × 844 phone | Light | Work and classes as lists |
| 820 × 1180 tablet | Dark | Week rows, work by class, lunch week first |
| 1440 × 900 desktop | Light | Week columns, work by date, class cards, lunch day first |

Each viewport covers sign-in, both locked management views, day, week, work, classes, lunch, search, all ten settings sections, eight admin tabs, privacy and terms. Extra cases open a course, wrap a long assignment in its detail dialog, search for absent results and simulate a calendar 503 with retry. The old `/automation.html` route redirects to `/#settings/calendar`. The desktop Tauri approval dialog uses the shell user agent and fictional pending approval responses. Chromium covers the web UI only. See [the native test guide](../native/visual-tests/README.md) for native renders.

Eight extra day cases in `tests/browser/visual-cases.mjs` rotate through the remaining palettes and layouts. The 108 captures include compact and vivid appearances. The suite samples combinations to bound runtime. It excludes real authorization flows, service worker caching, background sync and below-the-fold interactions.

The test opens a new in-memory demo database on loopback. Node and browser clocks read September 8, 2026 at 10 AM Eastern. The browser uses US English, device scale 1, reduced motion and the bundled display font. Each context blocks external requests, disables service workers and replaces changing analytics with fixed counts. The runner waits for page content, fonts and images before capture.

A pixel counts when any RGBA channel differs by more than 16 of 255. Up to 0.01% of pixels may differ to tolerate minor edge rasterization. That allows 32 pixels on the phone, 96 on the tablet and 129 on desktop. A solid 12 × 12 change above the channel tolerance exceeds all three limits. Dimensions must match. The suite runs one viewport at a time, compares one image pair at a time and caps each target at 128 captures with 4 million pixels and 16 MB per PNG. Keep all images local under `test-results/`.
