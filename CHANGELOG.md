# WickCentral changelog

## Unreleased

- Marked Friday, October 16 as a normal-rotation special day with no C block.
- Added a visual block editor for special schedules, with live previews and per-block skip controls.
- Kept block omissions consistent across the app, API, calendar feeds, and automation.

## 1.7.0 - October 10, 2026

- Added opt-in, 24-hour offline access to the schedule, visible assignments, and lunch menus through a restricted service-worker snapshot.
- Added a beta-only assignment detail page with a focused classwork layout.
- Kept authenticated API responses, class chats, classmates, personal tasks, email addresses, and tokens out of offline storage.

## 1.3.0 - September 23, 2026

- Added named Eat then meet and Meet then eat schedule days.
- Combined lunch with an adjacent Study Hall or Free period in schedule and calendar views.
- Added conservative automatic block detection for Classroom and Canvas courses.
- Fixed display-name sync and made first names the default.
- Added admin-approved class group chat.
- Added local completion for Canvas assignments without an online submission.
- Removed active email and bus automation while keeping calendar sync.
- Aligned assignment status chips.

## 1.2.0 — September 22, 2026

- Google authorization now returns immediately and schedules the first sync in the background.
- The Apps Script bootstrap caches its signed runtime in Script Properties and checks WickCentral for updates.
- Added a guided setup tour for class mapping/removal, optional Canvas setup, and phone calendars.
- Redesigned Assignments around missing, due today, due tomorrow, this week, later, and completed work.
- Added a Help area under the profile menu with setup instructions, troubleshooting, and release notes.

## 1.1.0 — September 15, 2026

- Added the school-owned Apps Script bridge for Classroom, Gmail, and a dedicated Google calendar.
- Added encrypted single-owner Canvas sync and private calendar feeds.
- Added push notifications, personal API tokens, and installable app support.

## 1.0.0 — September 6, 2026

- First WickCentral release with rotating schedules, assignments, class mapping, lunch menus, and calendar exports.
