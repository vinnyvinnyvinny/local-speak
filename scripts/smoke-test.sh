#!/usr/bin/env bash
# Starts an image, downloads both real models, and has local-transcribe check that what they say
# can be understood. A model can run without errors and still speak nonsense.
# Usage: scripts/smoke-test.sh IMAGE
set -euo pipefail
cd "$(dirname "$0")/.."

name="local-speak-smoke-$$"
listener="local-speak-smoke-listener-$$"
work=$(mktemp -d)
cleanup() {
  docker logs "$name" || true
  docker rm -f -v "$name" "$listener" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

docker run -d --name "$name" --memory 2g --memory-swap 2g -p 127.0.0.1::9879 "$1" >/dev/null
docker run -d --name "$listener" --memory 4g -e MODEL_TTL=300 -p 127.0.0.1::8080 \
  ghcr.io/vinnyvinnyvinny/local-transcribe:2.1.0 >/dev/null
url="http://$(docker port "$name" 9879/tcp)"
listener_url="http://$(docker port "$listener" 8080/tcp)"

for address in "$url" "$listener_url"; do
  for _ in $(seq 60); do
    curl -fs "$address/health" >/dev/null && break
    sleep 1
  done
done

version=$(jq -r .version package.json)
curl -fsS "$url/health" | jq -e --arg v "$version" '.status == "ok" and .version == $v' >/dev/null
test "$(docker exec "$name" id -u)" != 0
curl -fsS "$url/" | grep -q '<title>Local Speech Service</title>'

docker exec "$name" speak pull phonon-31m
docker exec "$name" speak pull supertonic-3

# check FORMAT REQUEST WORDS: speaks, listens, and looks for the words.
check() {
  curl -fsS --max-time 300 "$url/speak" -H 'content-type: application/json' -d "$2" -o "$work/speech.$1"
  heard=$(curl -fsS --max-time 600 "$listener_url/transcribe?model=parakeet-v3" -F "audio=@$work/speech.$1" | jq -r .transcript)
  echo "$1: $heard"
  grep -qi "$3" <<<"$heard"
}
check wav '{"text": "The quick brown fox jumps over the lazy dog. Then it sleeps."}' 'quick brown fox.*lazy dog.*sleep'
check opus '{"text": "The quick brown fox jumps over the lazy dog.", "voice": "hugh", "format": "opus"}' 'quick brown fox'
check mp3 '{"text": "The quick brown fox jumps over the lazy dog.", "format": "mp3", "stream": true}' 'quick brown fox'
check mp3 '{"text": "Die Besprechung wurde auf Donnerstag verschoben.", "model": "supertonic-3", "language": "de", "format": "mp3"}' 'besprechung.*donnerstag'

test "$(docker inspect -f '{{.State.OOMKilled}}' "$name")" = false
docker stop -t 30 "$name" >/dev/null
test "$(docker inspect -f '{{.State.ExitCode}}' "$name")" = 0
echo "Smoke test passed: $1"
