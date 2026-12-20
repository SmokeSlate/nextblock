# Source attribution

The original WickCentral was used as inspiration (https://apps.apple.com/us/app/wickcentral/id6760505647), its implementation of the schedule was checked to confirm that this projects implementation was correct.

The seven-day block rotation and weekday bell-time baseline were taken from the North Planner with details taken from WickCentral. The lunch calendar URL were gotten from the North Campus website (https://north.example).

North Campus and Google Classroom names identify the services being supported, not a sponsorship or official affiliation. The [bundled review calendar](config/north-2026-27-review.ics) uses [North's published 2026–27 dates](https://north.example/calendar). The [planner import](docs/PLANNER_IMPORT.md) documents the published schedule. No school PDF, school logo asset, user-uploaded photo, or font file is redistributed in this archive. App icons are original vector/polygon artwork, and interface icons are inline SVG paths.

There are no third-party JavaScript runtime packages. Node, SQLite, Docker base images and the optional Caddy proxy retain their own upstream licensing. The optional Python/Chromium rendering test requires separately installed developer tools and does not bundle their distributions.

## Automatic schedule extension

The extensions Node modules use built-in APIs. The Docker image additionally installs Python and Poppler from Debian packages; those tools are not vendored in this source archive. llama.cpp, cloudflared, and the Qwen3 model are obtained separately and remain subject to their own licenses. No third-party font files, model weights, school PDF copies, live student data, or production credentials are distributed here.
