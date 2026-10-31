> **Legacy baseline document (September 6, 2026).** Retained for the original WickCentral features. For version 1.1.0 email/calendar automation and current deployment requirements, use [DEPLOY.md](../DEPLOY.md), [AUTOMATION.md](AUTOMATION.md) and [the current test report](AUTOMATION_TEST_REPORT.md). Older dependency, permission and test-count statements below do not describe the new automation stack.

# Feature parity and additions

Parity target: the public `codebytaaron/wickcentral-north-school-app` repository's `wickapp` branch as inspected for this project. The installed App Store binary and any private backend changes were not available for a separate parity comparison.

| Original inspected feature | Redesigned implementation |
|---|---|
| Seven-day A–G rotation with five class blocks | Shared schedule engine; same block orders; configurable yearly anchor |
| Weekday-specific assembly/advisory/class/lunch times | Preserved as the baseline, with tests for both variants on all weekdays |
| Two lunch settings | Preserved and renamed by timing; optional verified grade mapping |
| Date selector and week navigation | Seven-day date strip, date picker, Today/This week, day/week timetable |
| Live current/next class and countdown | Live hero, progress, current period marking and next-period labels |
| Personal class names | Editable block labels and rooms; mapped Classroom names as a fallback |
| Name and preferences/reset | Account-backed profile, grade/lunch/theme preferences and reset |
| Holiday/no-school handling | Explicit date and range closures, year bounds, reviewable ICS imports |
| Snow/closure notices for today/tomorrow | Published notices plus today's closure/special-day detail and tomorrow exception banner |
| Lunch feed and daily/weekly menu browsing | Same configured source URL; bounded ICS parsing and last-success status |
| student support resource | Preserved alongside school calendar and Classroom links |
| App-like/mobile use | Responsive installable PWA with mobile bottom navigation and desktop sidebar |
| Local saved preferences | Server-backed preferences for authenticated users; optional 24-hour device snapshot for schedule, assignments, and lunch |

## Additions

Google school sign-in, active-student verification, own-course/assignment/submission sync, pagination and revocation handling; opt-in exact-course matching; per-course privacy; personal reminders; custom bell schedules and per-lunch variants; early dismissal/delay clipping; explicit rotation pauses/resets; an administrator calendar/review/notice console; export/disconnect/delete controls; encrypted Google credentials; Docker/HTTPS deployment files; tests and operational documentation.

## Intentional differences

The original onboarding grade labels conflicted with its actual timetable. They are not repeated as factual grade assignments. The redesigned app requires school verification rather than silently assigning all high-school students to the wrong lunch group.

The original fallback calendar was for 2025–26 and its scraper could classify ambiguous events as days off. This app starts unverified and requires review before imported school events alter the rotation. Current published reference dates are bundled for review, not silently approved.

Classmate detection is not a full roster extractor. It can show participating, opted-in students in the same actual Classroom course. It does not invent classmates for non-Classroom classes, use similar course names as proof, or reveal nonparticipants.

Cross-platform delivery is through the PWA. There are no signed native binaries or background push notifications. Calendar export is a snapshot; Classroom changes occur in Google Classroom itself. “Feature parity” applies to the inspected source functions above, not to all hypothetical features a school app might provide.
