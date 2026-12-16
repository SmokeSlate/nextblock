# Visual schedule exceptions

> Next Block design record. Screens, hostnames and implementation choices may have changed. See the [current guides](../README.md).

## Problem

An administrator can already close a day, trim it by time, or replace its periods, but removing one block requires hand-written JSON. The resolver also reports the five rotation blocks even when custom periods omit one, so the timeline and the day summary can disagree. The design must keep the rotation calendar, two lunch groups, API output, calendar exports, and the browser on one shared result.

## Usage

The common case should describe the change, not copy the whole day:

```js
const exception = {
  date: '2026-10-16',
  label: 'Homecoming Friday · no C block',
  kind: 'special',
  omittedBlocks: ['C']
};

daySchedule(exception.date, config, {[exception.date]: exception}, {grade: '9'});
// blocks: ['F', 'G', 'A', 'B']
// slots: the regular Friday schedule, with C removed
```

In the editor, the administrator chooses a date and sees the resolved periods as cards. Selecting or clearing a block changes the preview immediately. Publishing sends the same exception shape used by every other schedule consumer.

Exact `slots` and lunch-group `variants` remain available for genuinely different bell schedules such as exams and assemblies.

## Shape

`daySchedule()` stays the single compiler. A special-day exception may carry `omittedBlocks: Block[]`. The compiler builds the normal or selected weekday schedule, applies exact replacements when present, removes omitted class slots, clips start and dismissal times, then derives the displayed block order from the final slots. Rotation advancement remains independent from which blocks meet.

The server validates `omittedBlocks` at the existing exception boundary. Storage remains one JSON document per date, so no table migration or second representation is needed.

The browser owns only editor interaction. It asks `daySchedule()` for the regular date preview, renders block cards, and serializes unchecked blocks to `omittedBlocks`. It does not reproduce bell-time, lunch, or rotation rules.

This keeps the public interface small. One optional domain field hides the work of maintaining two lunch variants and every downstream export. Exact period replacement remains the escape hatch instead of growing a generic edit-operation language.

## Synthesis decision

The declarative overlay design won over storing a complete materialized day. It preserves future corrections to regular Friday times and represents "no C block" as one stable fact. The visual timeline and student-view preview from the materialized design were retained in the editor. A generic operation list was rejected because callers would need to understand edit ordering and compiler internals.

## Tradeoffs accepted

- We accept a fixed set of declarative edits in exchange for small, readable exception records.
- We accept that unusual schedules still need exact periods in exchange for keeping common changes tied to the regular bell schedule.
- We accept date-keyed records instead of grouped ranges because the existing API and audit model already treat each published date independently.

## Alternatives considered

- A complete schedule document for both lunch groups gives the editor a direct WYSIWYG artifact, but it freezes duplicated bell times and makes later baseline corrections miss the exception.
- A generic sequence of operations such as remove, move, and resize can express anything, but it exposes compiler ordering to every caller and creates more invalid combinations than the current exact-period escape hatch.

## Open questions and risks

- Should a later version make exact period editing visual for both lunch groups and move raw JSON behind an import/export disclosure?
- Should range exceptions become a first-class grouped record so an administrator can edit or remove the whole range at once?

## Next implementation step

Add `omittedBlocks` to validation and schedule compilation, then build the block-card editor against that shared result.
