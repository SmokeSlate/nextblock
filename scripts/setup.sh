#!/usr/bin/env sh
# Generate configuration without installing Node on the host. Requires Docker.
set -eu
cd "$(dirname "$0")/.."
if [ -e .env ]; then echo '.env exists; edit it instead of replacing the encryption key.'; exit 1; fi
docker run --rm -i -v "$PWD:/work" -w /work --user "$(id -u):$(id -g)" -e npm_config_cache=/tmp/npm-cache node:24-bookworm-slim sh -c 'npm ci --ignore-scripts --omit=dev && node scripts/setup.mjs'
