# Next Block documentation

## Using Next Block

[Student guide](STUDENT_GUIDE.md) · [Developer API](API_QUICKSTART.md) · [Privacy policy](https://nextblock.fyi/privacy) · [Terms of use](https://nextblock.fyi/terms)

Use the [student guide](STUDENT_GUIDE.md) for sign-in, schedules, manual classes, assignments, Classroom alerts, themes and account controls. Contact [admin@nextblock.fyi](mailto:admin@nextblock.fyi) or the administrator who provided access for help with an account.

## Building and operating the app

| Goal | Read |
| --- | --- |
| Run a fictional school locally | [Local preview](NEXT_BLOCK_PREVIEW.md) |
| Set up or upgrade a host | [Deployment](../DEPLOY.md), [production routing](NEXT_BLOCK_BETA.md), [operations and backups](OPERATIONS.md) |
| Understand how data moves | [Architecture](ARCHITECTURE.md), [automation](AUTOMATION.md), [sources](AUTOMATION_SOURCES.md) |
| Connect Google Classroom | [Setup and permissions](APPS_SCRIPT_SETUP.md), [bridge architecture](APPS_SCRIPT_ARCHITECTURE.md), [sync health](apps-script-observability.md) |
| Connect Canvas | [Setup](CANVAS_SETUP.md), [authentication and sync](CANVAS_ARCHITECTURE.md) |
| Build a third-party app | [API reference](API.md), [OpenAPI](https://nextblock.fyi/api/v1/openapi.json), [OAuth](https://nextblock.fyi/oauth-guide.html) |
| Ship an app or enable alerts | [Native builds and JAS](NATIVE_BUILDS.md), [updates](NATIVE_UPDATES.md), [Web Push](PUSH_NOTIFICATIONS.md) |
| Check the school calendar | [2026–27 planner import](PLANNER_IMPORT.md) |

## Website policies

The student and developer guides are drafts for repository review. The server loads only [privacy](site/privacy.html), [terms](site/terms.html) and [styles](site/guide.css) at startup. Change policy dates in [the guide renderer](../beta/guides.mjs). Each section needs an ID and an h2 heading for navigation. Restart the app and run `node --test tests/guides.test.mjs` and the [browser checks](NEXT_BLOCK_BETA.md#checks).

Keep student data, operator credentials and incident notes out of the published pages. Some app identifiers, filenames, script properties and trigger names predate Next Block. Use the exact names in setup commands to preserve installed apps and integrations.

## Historical records

These records explain past choices and test conditions. Use the guides above for current behavior.

- [Calendar baseline](CALENDARS.md), [original feature comparison](FEATURE_PARITY.md), [early setup](LEGACY_README.md) and [original test results](TEST_REPORT.md)
- [Student trigger incident](incidents/2026-10-19-apps-script-trigger-failures.md) and [design proposals](design/)
- [Admin configuration](ADMIN_CONFIGURATION_DESIGN.md), [1.3 design](NEXT_BLOCK_1_3_DESIGN.md), [navigation and lunch](NAV_LUNCH_CALENDAR_REDIRECT_DESIGN.md) and [profile and calendar](NAV_PROFILE_CALENDAR_DESIGN.md)
- [Notification design](NOTIFICATIONS_DESIGN.md), [offline work](offline-pwa-and-assignment-detail.md) and [PWA customization](pwa-customization-design.md)
