# Next Block documentation

## Using Next Block

[Student guide](STUDENT_GUIDE.md) · [Developer API](API_QUICKSTART.md) · [Privacy policy](https://nextblock.fyi/privacy) · [Terms of use](https://nextblock.fyi/terms)

Use the [student guide](STUDENT_GUIDE.md) for sign-in, schedules, manual classes, assignments, Classroom alerts, themes and account controls. Contact [admin@nextblock.fyi](mailto:admin@nextblock.fyi) or the administrator who provided access for help with an account.

## Building and operating the app

| Goal | Read |
| --- | --- |
| Run a fictional school locally | [Local preview](NEXT_BLOCK_PREVIEW.md) |
| Set up or upgrade a host | [Deployment](../DEPLOY.md), [production routing](PRODUCTION.md), [operations and backups](OPERATIONS.md) |
| Understand how data moves | [Architecture](ARCHITECTURE.md), [automation](AUTOMATION.md), [sources](AUTOMATION_SOURCES.md) |
| Connect Google Classroom | [Setup and permissions](APPS_SCRIPT_SETUP.md), [bridge architecture](APPS_SCRIPT_ARCHITECTURE.md), [sync health](apps-script-observability.md), [October 2026 trigger incident](incidents/2026-10-19-apps-script-trigger-failures.md) |
| Connect Canvas | [Setup](CANVAS_SETUP.md), [authentication and sync](CANVAS_ARCHITECTURE.md) |
| Build a third-party app | [API reference](API.md), [OpenAPI](https://nextblock.fyi/api/v1/openapi.json), [OAuth](OAUTH.md) |
| Ship an app or enable alerts | [Native builds and JAS](NATIVE_BUILDS.md), [updates](NATIVE_UPDATES.md), [Web Push](PUSH_NOTIFICATIONS.md), [native alerts](NATIVE_PUSH.md) |
| Check the school calendar | [2026–27 planner import](PLANNER_IMPORT.md) |
| Compare the five student clients | [Feature parity audit v1, December 2026](PARITY-v1.md) |

## Website policies

The student and developer guides are drafts for repository review. The server loads only [privacy](site/privacy.html), [terms](site/terms.html) and [styles](site/guide.css) at startup. Change policy dates in [the guide renderer](../server/guides.mjs). Each section needs an ID and an h2 heading for navigation. Restart the app and run `node --test tests/guides.test.mjs` and the [browser checks](PRODUCTION.md#checks).

Keep student data, operator credentials and incident notes out of the published pages. Some app identifiers, filenames, script properties and trigger names predate Next Block. Use the exact names in setup commands to preserve installed apps and integrations.
