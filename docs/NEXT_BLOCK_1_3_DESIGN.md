# Next Block 1.3 design

> Next Block design record. Screens, hostnames and implementation choices may have changed. See the [current guides](README.md).

## Decision

Keep the timetable engine responsible for school facts and apply student-specific naming and folding in `schedule-presentation.js`.

The alternative was to pass course names into `daySchedule()` and make it emit a combined free period. That would mix a student's mutable class setup into the canonical rotation engine, and every caller would need to understand the larger input shape.

The selected design adds a named lunch-order override to an exception and a presentation function that combines a contiguous lunch plus a mapped Study Hall or Free course. The original slots remain available for verification. Dashboard views, calendar generation, and exports use the presented slots.

## Data ownership

- `exceptions.value.lunchOrder` owns day-specific `eat_then_meet` and `meet_then_eat` choices.
- `users.settings.courseBlocks` owns confirmed and conservatively detected course-to-block mappings. An empty value records an intentional “do not map” choice.
- `users.google_name` stores the provider identity. `users.name` stores the display name. `display_name_customized` prevents later syncs from overwriting a user edit.
- `assignment_overrides` stores local completion for Canvas work that has no online submission.
- `course_chat_approvals` is the admin gate for each class. Messages remain unavailable unless the user has a current membership in that approved class.

## Boundaries

Google Classroom and Canvas snapshots pass through one academic-store transaction. That transaction preserves manual mappings, auto-maps only strong unambiguous block matches, and leaves collisions unresolved for the setup guide.

Class chat authorization runs on every read and write. It checks admin approval, verified student status, and fresh course membership. The browser never decides access.

Email ingestion and bus generation leave the active product path in this release. Historical tables remain so the change does not destroy old data. Calendar sync continues to run in the background.

## Verification

Unit tests cover lunch-order overrides, free-period folding, automatic mapping, display-name persistence, Canvas completion overrides, and chat authorization. The existing Node tests and project checks must also pass before release.
