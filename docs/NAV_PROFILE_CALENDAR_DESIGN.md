# Navigation, profile, and calendar presentation

> Next Block design record. Screens, hostnames and implementation choices may have changed. See the [current guides](README.md).

## Caller usage

```js
const presentation = schedulePresentation(settings, visibleCourses);
presentation.courseForBlock('A');
presentation.nameForBlock('A');
presentation.roomForBlock('A');
scheduleIcal({ settings: presentation.calendarSettings(), ...range });

const account = schoolProfile({ email, name, photoUrl }, allowedDomains);
```

The browser renders one navigation registry as desktop tabs or the mobile dock. Clicking the account photo opens a menu with Settings, sync, appearance, administration when allowed, and sign out.

## Interfaces

```js
schedulePresentation(settings, courses) -> {
  courseForBlock(block),
  nameForBlock(block),
  roomForBlock(block),
  calendarSettings()
}

schoolProfile(value, allowedDomains) -> {
  email,
  domain,
  name,
  photoUrl
}
```

`photoUrl` accepts only HTTPS Googleusercontent URLs returned by Google Classroom. An empty value keeps the initials fallback.

## Module map

- `public/core/schedule-presentation.js` owns course-to-block display rules shared by the browser and server.
- `public/app.js` owns navigation state and the account menu.
- `server/apps-script.mjs` validates the Google profile at the signed bridge boundary.
- `server/db.mjs` persists and exposes the validated photo URL.
- `server/ical.mjs` consumes already-resolved calendar settings.
- `server/automation/calendar.mjs` uses the same presentation rules as the page and snapshot exporter.

## Decision

Keep one page router and one account record. Do not introduce a second UI framework or a separate profile service. Replace the desktop sidebar with horizontal tabs, retain the phone dock, and centralize the repeated schedule presentation rules in one small shared module.
