# Source attribution

The original WickCentral was used as inspiration (https://apps.apple.com/us/app/wickcentral/id6760505647), its implementation of the schedule was checked to confirm that this projects implementation was correct.

The seven-day rotation and bell times come from a school planner, with additional details from WickCentral. The campus labels and school domains in this repository are placeholders.

The project has no official affiliation with either school or Google Classroom. The [bundled calendar](config/north-2026-27-review.ics) contains school-year dates for review. The [planner import guide](docs/PLANNER_IMPORT.md) explains how the schedule was added. App icons are original artwork. Interface icons use inline SVG paths.

There are no third-party JavaScript runtime packages. Node, SQLite, Docker base images and the optional Caddy proxy retain their own upstream licensing. The optional Python/Chromium rendering test requires separately installed developer tools and does not bundle their distributions.

## Automatic schedule extension

The extensions Node modules use built-in APIs. The Docker image additionally installs Python and Poppler from Debian packages; those tools are not vendored in this source archive. llama.cpp, cloudflared, and the Qwen3 model are obtained separately and remain subject to their own licenses. No third-party font files, model weights, school PDF copies, live student data, or production credentials are distributed here.
