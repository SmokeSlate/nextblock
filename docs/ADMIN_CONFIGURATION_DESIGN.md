# Admin configuration design

> Next Block design record. Screens, hostnames and implementation choices may have changed. See the [current guides](README.md).

## Usage first

An administrator opens Admin and lands on Overview. They can answer four questions without visiting every tab:

1. Is the school year verified?
2. Are server-managed integrations configured?
3. Is anything waiting for review or failing?
4. Which screen fixes the problem?

Each warning links to the exact admin tab that owns the change. The overview never receives access tokens, shared secrets, private keys, or full feed URLs.

## Chosen interface

```js
// Server boundary. Safe to include only in an authenticated admin response.
adminConfigurationView(env) => {
  classroom: { configured, setting },
  canvas: { configured, setting, host },
  notifications: { configured, setting },
  schoolFeed: { configured, setting },
  lunchFeed: { configured, setting },
  ai: { configured, setting, model },
  automation: { configured, setting }
}

// Browser domain model. No DOM access.
adminOverview({ state, config }) => {
  checks: [{ id, label, ready, detail, tab }],
  actions: [{ id, label, detail, tab, severity }],
  readyCount,
  totalCount
}
```

`server/admin-configuration.mjs` owns the environment-to-safe-status boundary. `public/core/admin-overview.js` owns readiness and action priority. `public/app.js` only renders those results and changes tabs.

## Alternatives considered

One option was to let the browser edit `.env` values. That would put deployment credentials and restart behavior inside the student-facing application. A malformed value could also take the service down before the administrator could repair it. This option was rejected.

Another option was to calculate all status rules directly inside `renderAdmin`. It needs fewer files, but it would make an already large renderer harder to test and would repeat rules when status badges are added elsewhere. The small pure overview module keeps those rules in one place.

## Synthesis decision

Use a read-only configuration report for server-managed settings and keep operational school data editable through the existing admin APIs. Add one overview instead of another collection of unrelated controls. This gives administrators a clear starting point without turning Next Block into a process manager or secret vault.

