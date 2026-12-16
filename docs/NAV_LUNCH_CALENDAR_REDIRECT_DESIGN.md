# Navigation, dining, calendar, and Apps Script return design

> Next Block design record. Screens, hostnames and implementation choices may have changed. See the [current guides](README.md).

## Grounding flow

1. A student enters through one of four persistent destinations: Schedule, Assignments, Classes, or Lunch.
2. Schedule opens on the useful daily view, with Week and Month available as alternate presentations of the same schedule model.
3. Lunch compares North and South Campus for the selected day, then exposes the rest of the school week without mixing dining with unrelated campus links.
4. Classes keeps the common action—opening the source course—visible. Destructive or infrequent actions live behind a per-course overflow menu.
5. Next Block keeps a same-origin handoff page open and launches Apps Script in a separate tab. The original page polls the browser-bound pairing and creates the session after the signed bridge call succeeds. After pairing, Apps Script submits a `_top` GET form to Next Block's validated callback URL. The example destination is never used.

## Candidate A: localized additions

- Keep the existing North-only `lunch` table and add a separate South table.
- Add a calendar-only branch to the existing day/week renderer.
- Reuse the current campus page and rename it Lunch.

This minimizes the first diff, but duplicates menu storage and import behavior and leaves campus concepts in a dining-only destination. It also makes a third dining source disproportionately expensive.

## Candidate B: model dining sources explicitly (chosen)

- Give every lunch row a `school` identity and use `(school, date)` as its key.
- Keep North's iCalendar import and add a bounded South Campus FLIK/Nutrislice adapter behind the same menu shape.
- Replace Campus with a dedicated two-school Lunch page.
- Add Month as a first-class Schedule mode, rendered full width from the existing authoritative schedule calculation.
- Use native `details` menus for secondary course actions and keep a visible source link.
- Keep the server-owned polling handoff page and have Apps Script auto-submit a `_top` form to Next Block's validated callback URL.

This is slightly deeper work, but it removes duplicated assumptions and gives each requested behavior a stable owner.

## Interfaces and ownership

```text
LunchSchool = "north" | "south"
LunchMenu   = { school, date, items[], updated_at }

server/lunch.mjs
  fetchSouthLunch({ now, weeks, fetchFn }) -> LunchMenu[]
  replaceLunchRange(db, school, rows, start, end, updatedAt)

server/feeds.mjs
  importFeed(db, "lunch", ics) -> North LunchMenu[]
  syncFeeds(db, env) -> sync school calendar + both dining sources

public/app.js
  renderToday() -> day | week | month
  renderLunch() -> selected-day comparison + school-week overview
  renderClasses() -> visible source action + overflow actions
```

The database migration maps every existing lunch row to `north`, so current production data remains valid. Calendar mirroring continues to use North lunch only because it represents the Next Block user's own campus schedule.

## Verification phases

- [x] Redirect regression test verifies that the automatic form targets Next Block, preserves pairing state, and never uses the example Google destination.
- [x] Database migration and both-school lunch ingestion tests pass.
- [x] UI checks cover the four-item sidebar, Lunch naming, course overflow/open actions, and Month calendar.
- [x] Full test suite passes locally and in the production container.
- [x] Production is backed up, deployed, health-checked, and inspected in the browser.
