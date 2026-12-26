#!/usr/bin/env bash
# Checks that every file naming a version agrees.
# Usage: scripts/check-version.sh VERSION
cd "$(dirname "$0")/.."
version=${1:?Usage: scripts/check-version.sh VERSION}
failed=0

check() {
  local what=$1
  shift
  "$@" >/dev/null || { echo "Not ready for $version: $what"; failed=1; }
}

check "package.json" jq -e --arg v "$version" '.version == $v' package.json
check "docker-compose.yml image" grep -F "image: ghcr.io/vinnyvinnyvinny/local-speak:$version" docker-compose.yml
check "README download links" grep -F "/v$version/docker-compose.yml" README.md
check "CHANGELOG entry" grep -xF "## $version" CHANGELOG.md
exit "$failed"
