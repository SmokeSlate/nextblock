# Source attribution

The original WickCentral source was inspected at:

https://github.com/codebytaaron/wickcentral-north-school-app/tree/wickapp

The seven-day block rotation and weekday bell-time baseline were adapted from `src/lib/schedule.ts`. The lunch calendar URL and student support resource were retained from the source application's components/backend. The original source is MIT-licensed, copyright (c) 2026 codebytaaron. Its permission and warranty terms are reproduced in this project's LICENSE, retaining that attribution.

The redesigned interface, self-hosted Node backend, student-scoped Google integration, explicit calendar engine, privacy controls, Docker files and tests were written for this project. No original developer's contact details are presented as support contacts for the new deployment.

North Campus and Google Classroom names identify the services being supported, not a sponsorship or official affiliation. The published school-year dates are factual reference data with the source recorded in CALENDARS.md and the bundled calendar. No school PDF, school logo asset, user-uploaded photo, or font file is redistributed in this archive. App icons are original vector/polygon artwork, and interface icons are inline SVG paths.

There are no third-party JavaScript runtime packages. Node, SQLite, Docker base images and the optional Caddy proxy retain their own upstream licensing. The optional Python/Chromium rendering test requires separately installed developer tools and does not bundle their distributions.

## Automatic schedule extension

The extension retains the preceding project attribution. Its Node modules use built-in APIs. The Docker image additionally installs Python and Poppler from Debian packages; those tools are not vendored in this source archive. llama.cpp, cloudflared, and the Qwen3 model are obtained separately and remain subject to their own licenses. No third-party font files, model weights, school PDF copies, live student data, or production credentials are distributed here.
