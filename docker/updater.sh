#!/bin/sh
# The updater's loop (docker/updater.Dockerfile). Runs as whoever owns the checkout, with the Docker socket's group,
# so what a pull writes stays yours on Linux (on a Mac, Docker Desktop maps ownership by itself and this stays root).
set -eu
app="${DECK_APP:?DECK_APP: the checkout's path}"
cd "$app"
uid=$(stat -c %u .) gid=$(stat -c %g .)
if [ "$(id -u)" = 0 ] && [ "$uid" != 0 ]; then
  sock=$(stat -c %g /var/run/docker.sock 2>/dev/null || echo "$gid")
  exec /bin/setpriv --reuid="$uid" --regid="$gid" --groups="$sock" env HOME="$HOME" "$0" "$@"
fi
# a fleet machine: its standby updates it. Compose leaves this service out there only when it read .env.fleet, which a
# plain `docker compose up` doesn't: so it checks again here, and idles rather than race the standby
role=$(grep -h '^DECK_ROLE=' .env .env.fleet 2>/dev/null | tail -1 | cut -d= -f2-)
if [ -n "$role" ]; then echo "a fleet machine ($role): its standby updates it, so this updater idles"; exec sleep infinity; fi
dir="${CONCIERGE_DIRNAME:-concierge}"
[ -d "$HOME/.local/state/review-deck" ] && [ ! -d "$HOME/.local/state/$dir" ] && dir=review-deck
state="$HOME/.local/state/$dir"
mkdir -p "$state"
log="$state/update.log"
# what runs now was built from this checkout by `docker compose up --build`: noted as deployed, so the first round
# doesn't build it all over again
name=$(grep -h '^DECK_NAME=' .env .env.fleet 2>/dev/null | tail -1 | cut -d= -f2-)
deployed="$state/deployed${name:+.$name}"
if [ ! -s "$deployed" ]; then
  { git rev-parse HEAD; [ -d fleet/.git ] && git -C fleet rev-parse HEAD; true; } > "$deployed" 2>/dev/null || rm -f "$deployed"
fi
echo "$(date -u): the updater is on: Update now within a minute, and an update every ${DECK_UPDATE_HOURS:-12}h" >> "$log"
every=$(( ${DECK_UPDATE_HOURS:-12} * 3600 )) last=$(date +%s)
while :; do
  sleep 60
  if [ $(( $(date +%s) - last )) -ge "$every" ]; then
    bin/update >> "$log" 2>&1 || true; last=$(date +%s)
  else
    bin/update --if-asked >> "$log" 2>&1 || true
  fi
done
