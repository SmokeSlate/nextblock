#!/usr/bin/env sh
# Generate configuration without installing Node on the host. Requires Docker.
set -eu
cd "$(dirname "$0")/.."
if [ -e .env ]; then echo '.env exists; edit it instead of replacing the encryption key.'; exit 1; fi
docker run --rm -i -v "$PWD:/work" -w /work --user "$(id -u):$(id -g)" node:24-bookworm-slim node scripts/setup.mjs
