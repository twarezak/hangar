#!/usr/bin/env bash
# Takes the README screenshots again, in both themes, from invented data.
# Needs Python 3, agent-browser, and `npm install` done in app/.
# Uses pngquant to make the files smaller when it is installed.
#
# It works on a copy of the UI in a temporary folder, so your own
# app/ui/public/mock-snapshot.json is neither read nor changed.
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd)
out="$repo/docs/screenshots"
port=5188
tmp=$(mktemp -d)
server=
cleanup() {
  [ -z "$server" ] || kill "$server" 2>/dev/null || true
  for theme in dark light; do agent-browser --session "hangar-$theme" close >/dev/null 2>&1 || true; done
  rm -rf "$tmp"
}
trap cleanup EXIT

command -v agent-browser >/dev/null || { echo "agent-browser is not installed" >&2; exit 1; }
[ -d "$repo/app/node_modules" ] || { echo "Run npm install in app/ first" >&2; exit 1; }

python3 "$repo/scripts/demo-data.py" "$tmp/demo/data"
hangar() { cargo run -q --manifest-path "$repo/Cargo.toml" -p hangar -- --data "$tmp/demo" --today 2026-12-19 "$@"; }
hangar check

mkdir -p "$tmp/app/ui/public" "$out"
cp "$repo/app/package.json" "$repo/app/tsconfig.json" "$repo/app/vite.config.ts" "$tmp/app/"
cp -R "$repo/app/ui/src" "$repo/app/ui/index.html" "$tmp/app/ui/"
ln -s "$repo/app/node_modules" "$tmp/app/node_modules"
hangar snapshot > "$tmp/app/ui/public/mock-snapshot.json"

cd "$tmp/app"
node node_modules/vite/bin/vite.js --port "$port" --strictPort > "$tmp/vite.log" 2>&1 &
server=$!
for _ in $(seq 50); do
  kill -0 "$server" 2>/dev/null || { cat "$tmp/vite.log" >&2; exit 1; }
  curl -sf "http://localhost:$port/mock-snapshot.json" >/dev/null && break
  sleep 0.2
done

shoot() (
  theme=$1
  ab() { agent-browser --session "hangar-$theme" "$@" >/dev/null; }
  # name, window height, seconds to let animations finish
  snap() {
    ab set viewport 1280 "$2" 2
    ab eval "document.activeElement?.blur()"
    ab mouse move 1279 1
    sleep "${3:-0.5}"
    ab screenshot "$tmp/$1-$theme.png"
  }
  ab open "http://localhost:$port/"
  ab eval "localStorage.setItem('hangar.theme', '$theme'); location.reload()"
  ab wait ".view-key, .go-key"
  sleep 1
  ab press Meta+4; snap map 640
  ab press Meta+2; snap up-next 800
  ab press Meta+1; snap projects 560
  ab find text "bakery.example" click; snap project 800
  ab press Meta+1; ab click "button.wordmark"; snap welcome 800 3
)
shoot dark & dark=$!
shoot light & light=$!
wait "$dark"
wait "$light"

if command -v pngquant >/dev/null; then
  pngquant --quality 80-98 --skip-if-larger --force --ext .png "$tmp"/*.png || [ $? -eq 98 ]
fi
cp "$tmp"/*.png "$out/"
echo "Wrote $(ls "$tmp"/*.png | wc -l | tr -d ' ') screenshots to docs/screenshots"
