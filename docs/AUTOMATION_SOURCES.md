# Next Block sources and provenance

School names and URLs below are placeholders. Configure live feeds privately.

This records the original source review. Use [Automation](AUTOMATION.md) for the services currently enabled and [Apps Script setup](APPS_SCRIPT_SETUP.md) for the current Google permissions.

Checked during implementation on September 8, 2026. Public pages and API documentation establish source locations and integration behavior; they do not prove live school authorization or that a feed can be fetched from a particular server.

## School sources

- Official dining page, separate Upper School calendar: https://my.north.example/campus-services/dining-hall
- Existing project lunch subscription, retained as configurable default: https://my.north.example/calendar/lunch.ics
- South Campus Dining Commons: https://www.south.example/diningcommons
- South Campus public FLIK/Nutrislice menu, Middle & Upper School lunch: https://dining.south.example/
- Official family portal/Quicklinks: https://my.north.example/
- Official 2026–27 school-year reference: https://north.example/calendar
- 2026–27 North Campus bus routes: https://north.example/calendar
- 2026–27 Main Campus bus routes: https://north.example/calendar

The school-year PDF was inspected, including its page image. Its holiday/closing information is a reference for the existing review proposals, not proof of a daily rotation anchor or a published bus time. The current dining page and official bus links were located. The lunch ICS fetch and bus PDF download were not successfully completed in the build environment. No real daily menu or specific bus route/time was fabricated. Confirm the live feed and your personal trip selections on deployment. Scanned attachments and linked portal documents not actually fetched remain review items.

The prior Next Block app is the source of the inherited schedule engine and configured feed URL. Attribution remains in `THIRD_PARTY_NOTICES.md`. The timetable engine's original source does not independently verify a later academic year's bell pattern or lunch mapping.

## Integration references

- Apps Script web apps and execution identity: https://developers.google.com/apps-script/guides/web
- Apps Script installable triggers: https://developers.google.com/apps-script/guides/triggers/installable
- Advanced Gmail service: https://developers.google.com/apps-script/advanced/gmail
- Gmail authorization scopes: https://developers.google.com/workspace/gmail/api/auth/scopes
- Advanced Classroom service: https://developers.google.com/apps-script/advanced/classroom
- Google Classroom courses resource: https://developers.google.com/workspace/classroom/reference/rest/v1/courses
- Student-scoped course listing: https://developers.google.com/workspace/classroom/reference/rest/v1/courses/list
- Own student submissions: https://developers.google.com/workspace/classroom/reference/rest/v1/courses.courseWork.studentSubmissions/list
- Calendar least-privilege scopes: https://developers.google.com/workspace/calendar/api/auth
- Create a secondary calendar: https://developers.google.com/workspace/calendar/api/v3/reference/calendars/insert
- Read owned calendar metadata for recovery: https://developers.google.com/workspace/calendar/api/v3/reference/calendars/get
- Event creation and custom IDs: https://developers.google.com/workspace/calendar/api/guides/create-events
- llama.cpp server and constrained-output options: https://github.com/ggml-org/llama.cpp/tree/master/tools/server
- Official Qwen3-4B GGUF model: https://huggingface.co/Qwen/Qwen3-4B-GGUF
- Cloudflare outbound tunnel architecture: https://developers.cloudflare.com/tunnel/
- Named-tunnel setup: https://developers.cloudflare.com/tunnel/setup/
- TUNNEL_TOKEN environment setting: https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/run-parameters/
- Google app passwords, where permitted: https://support.google.com/mail/answer/185833

The model choice is a compact starting configuration, not a school-announcement accuracy benchmark. Docker image tags and external policies can change; validate and pin the actual images you deploy.
