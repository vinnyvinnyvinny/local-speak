#!/usr/bin/env bash
# Starts an image, which downloads its default model by itself, downloads three more, copies a voice, and has local-transcribe check that what they say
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

docker run -d --init --name "$name" --memory 4g --memory-swap 4g -e SPEAK_CLONING=true -e SPEAK_AUTO_DOWNLOAD=true -p 127.0.0.1::9879 "$1" >/dev/null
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
curl -fsS "$url/" | grep '<title>Local Speech Service</title>' >/dev/null

# The model must arrive by itself, without being asked for.
for _ in $(seq 300); do
  curl -fsS "$url/health" | jq -e .model_ready >/dev/null && break
  sleep 1
done
curl -fsS "$url/health" | jq -e .model_ready >/dev/null
docker exec "$name" speak pull supertonic-3
docker exec "$name" speak pull pocket-tts-en
docker exec "$name" speak pull zonos3-mini

# check FORMAT REQUEST WORDS [PATH]: speaks, listens, and looks for the words.
check() {
  curl -fsS --max-time 300 "$url${4:-/speak}" -H 'content-type: application/json' -d "$2" -o "$work/speech.$1"
  heard=$(curl -fsS --max-time 600 "$listener_url/transcribe?model=parakeet-v3" -F "audio=@$work/speech.$1" | jq -r .transcript)
  echo "$1: $heard"
  grep -qi "$3" <<<"$heard"
}
check wav '{"text": "The quick brown fox jumps over the lazy dog. Then it sleeps."}' 'quick brown fox.*lazy dog.*sleep'
check opus '{"text": "The quick brown fox jumps over the lazy dog.", "voice": "hugh", "format": "opus"}' 'quick brown fox'
check mp3 '{"text": "The quick brown fox jumps over the lazy dog.", "format": "mp3", "stream": true}' 'quick brown fox'
check mp3 '{"input": "The quick brown fox jumps over the lazy dog.", "model": "tts-1", "voice": "alloy"}' 'quick brown fox' /v1/audio/speech
check mp3 '{"text": "Die Besprechung wurde auf Donnerstag verschoben.", "model": "supertonic-3", "language": "de", "format": "mp3"}' 'besprechung.*donnerstag'

# Copies one of Phonon's voices, so that no real person's is needed.
check wav '{"text": "I took the early train into the city today, and the light over the river was wonderful. When I reached the office, everyone was talking about the new project.", "voice": "hugh"}' 'early train.*river.*project'
curl -fsS "$url/voices" -F name=Copy -F consent=permission -F "recording=@$work/speech.wav" | jq -e '.id == "copy"' >/dev/null
check mp3 '{"text": "The meeting moved to Thursday. Please bring the signed forms.", "model": "pocket-tts-en", "voice": "copy", "format": "mp3", "stream": true}' 'meeting.*thursday.*forms'
check wav '{"text": "Das Treffen ist am Donnerstag um drei Uhr.", "model": "zonos3-mini", "language": "de"}' 'treffen.*donnerstag'
check mp3 '{"text": "The meeting moved to Thursday. Please bring the signed forms.", "model": "zonos3-mini", "voice": "copy", "format": "mp3"}' 'meeting.*thursday.*forms'
docker exec "$name" speak remove-voice copy
test -z "$(docker exec "$name" ls /data/voices)"

test "$(docker inspect -f '{{.State.OOMKilled}}' "$name")" = false
docker stop -t 30 "$name" >/dev/null
test "$(docker inspect -f '{{.State.ExitCode}}' "$name")" = 0
echo "Smoke test passed: $1"
