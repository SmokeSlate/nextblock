> **Legacy baseline document (September 6, 2026).** Retained for the original WickCentral features. For version 1.1.0 email/calendar automation and current deployment requirements, use [DEPLOY.md](../DEPLOY.md), [AUTOMATION.md](AUTOMATION.md) and [the current test report](AUTOMATION_TEST_REPORT.md). Older dependency, permission and test-count statements below do not describe the new automation stack.

# Calendar rules and special schedules

## Sources and confidence

The baseline A–G sequence and standard bell times were reconstructed from the public WickCentral source, branch `wickapp`, file `src/lib/schedule.ts`. The source describes a March 2026 reference date. It does not prove the 2026–27 A–G anchor or grade/lunch mapping.

For a fresh 2026–27 installation, `server/seed-calendar.mjs` loads `config/north-2026-27-review.ics` into the review queue once. The source is North's published **2026–2027 school year calendar**, updated December 11, 2025, inspected September 6, 2026:

https://north.example/calendar

The app uses its September 8 opening and June 8 MS/US closing ceremony as initial year bookends, not proof of ordinary classes on every intervening weekday. The nine holiday/vacation candidates are still pending until reviewed. Vacation intervals are derived from the day after the published dismissal date to the day before classes resume. They exclude the dismissal day itself. The two early-dismissal days are flagged with notices but no dismissal time is invented.

The PDF does not establish exam-day periods, every grade's last class, weather cancellations, the A–G starting sequence, or lunch assignments. Confirm those separately. The complete configuration stays marked **unverified** until an operator checks it.

## Rotation

The cycle is `ABCDE → FGABC → DEFGA → BCDEF → GABCD → EFGAB → CDEFG`, then repeat. Date arithmetic is date-only and UTC-based; live school clocks and exported event times use America/New_York.

Weekends and dates outside the configured school year are non-instructional unless an in-year weekend is explicitly made instructional. A closed date does not advance the rotation. An instructional special day advances it by default, even if dismissal is early. Use `countsForRotation: false` for a special day that the school says must not advance. An explicit `rotationIndex` resets that date and anchors the following sequence.

Lunch options are timing-based, not an invented grade split:

- `variant1`: later lunch on Monday/Tuesday/Thursday/Friday, earlier lunch Wednesday.
- `variant2`: earlier lunch on Monday/Tuesday/Thursday/Friday, later lunch Wednesday.

A personal choice takes precedence over the configured grade mapping. With neither set, variant1 is the fallback and the settings screen explains that it needs confirmation.

## Publish from the interface

Administration → Special days supports an inclusive date range, label, closure, delayed start, early dismissal, custom JSON periods, or another weekday's standard template. Custom periods may be entered as one array for everyone or an object with `variant1` and `variant2` arrays.

A delay **clips/removes periods before the specified start**; it does not invent a fully compressed timetable. Early dismissal clips/removes periods after its time. When school publishes a completely rearranged schedule, use exact custom periods instead.

An empty custom-period array suppresses the normal timetable and displays that schedule details are pending. This is useful when a special date is known but its times have not yet been released. Do not label the full year verified on that basis.

## Data examples

Full-day closure:

```json
{"date":"2026-09-21","kind":"closed","label":"Yom Kippur — no school"}
```

Illustrative delayed start (the time below is an example, not an official school announcement):

```json
{"date":"2027-01-12","kind":"special","label":"Example two-hour delay","notBefore":"10:10","countsForRotation":true}
```

Custom periods (24-hour clocks; illustrative):

```json
{
  "date": "2027-01-13",
  "kind": "special",
  "label": "Example exam day",
  "countsForRotation": false,
  "slots": [
    {"label":"First exam","start":"09:00","end":"10:30","type":"class","block":"A"},
    {"label":"Break","start":"10:30","end":"10:45","type":"other"},
    {"label":"Second exam","start":"10:45","end":"12:15","type":"class","block":"B"}
  ]
}
```

The web form's **Custom periods JSON** field accepts just the `slots` array above, or:

```json
{
  "variant1": [
    {"label":"A","start":"09:00","end":"10:00","type":"class","block":"A"},
    {"label":"Lunch","start":"12:00","end":"12:30","type":"lunch"}
  ],
  "variant2": [
    {"label":"A","start":"09:00","end":"10:00","type":"class","block":"A"},
    {"label":"Lunch","start":"12:30","end":"13:00","type":"lunch"}
  ]
}
```

Periods must be chronological, nonoverlapping, have positive duration, and use one of `class`, `lunch`, `advisory`, `assembly`, or `other`. A schedule has at most 30 periods. Labels and block names are plain text, not HTML.

A date may also specify `blocks` (five distinct A–G values), `rotationIndex` (0–6), `templateWeekday` (1=Monday through 5=Friday), or `instructional: true` for an in-year weekend. Applying a range applies the same exception to every date in that range; do not set a rotation reset on a multi-day range unless that repetition is intentional.

## ICS imports

School import: upload `.ics` in Administration → Imports. Each supported event becomes a proposal, not a closure. Approve “no classes” only when the event really closes the Upper School for the entire displayed interval. Ignore informational events. Special bell schedules should be entered explicitly under Special days.

For the configured `SCHOOL_ICS_URL`, background synchronization is more selective: it scans the live school iCal and queues events whose title/description looks like a closure, holiday, vacation/break, early dismissal, delayed start, half-day, special schedule, or exam/testing schedule. It never converts those events into closures automatically. This lets the iCal contribute newly added holidays and special days without flooding the review queue with coffees, athletics, parent events, and other ordinary calendar entries. Use North Main Calendar → **Calendar RSS Feeds** → **Standard iCal URL** for this value; do not use the dining/lunch feed as the school-closure source.

Lunch import: the event description is split into plain-text menu lines. Multiple same-day entries are merged. A successful import replaces the year's cached menu snapshot with the supplied feed. Empty, malformed or failed imports do not erase previous data.

The bounded importer handles unfolded lines, escaped text, all-day date ranges, time-zone-aware nonrecurring events, basic daily/weekly/monthly/yearly all-day recurrence, selected BYDAY/BYMONTH/BYMONTHDAY rules, RDATE, EXDATE and recurrence replacements/cancellations. It is **not a complete RFC 5545 implementation**. Unsupported rules, timed recurrence, DURATION and unsupported recurrence clauses produce explicit warnings or a rejected import rather than a guessed schedule. Export those feeds as individual events or enter the dates manually.

Limits: 2 MB input, 10,000 source VEVENTs, 20,000 expanded events, a maximum 400-day school-year window, bounded recurrence history. Recurrence overrides use the base event's day span; use individually expanded events when an override changes its duration. Reviewed closures remain until an administrator removes or replaces them; a removed or cancelled source event does not silently undo an approved closure.

Calendar export produces an authenticated, downloaded **snapshot**, not a public subscription URL. It uses UTC DTSTART/DTEND converted from New York times, escapes text, folds UTF-8 lines, and excludes non-instructional days. Re-export after the school changes a schedule.
