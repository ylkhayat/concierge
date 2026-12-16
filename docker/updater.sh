#!/bin/sh
# The updater's loop (docker/updater.Dockerfile). Runs as whoever owns the checkout, with the Docker socket's group,
# so what a pull writes stays yours on Linux (on a Mac, Docker Desktop maps ownership by itself and this stays root).
set -eu
app="${DECK_APP:?DECK_APP: the path of the checkout}"
cd "$app"
uid=$(stat -c %u .) gid=$(stat -c %g .)
if [ "$(id -u)" = 0 ] && [ "$uid" != 0 ]; then
  sock=$(stat -c %g /var/run/docker.sock 2>/dev/null || echo "$gid")
  exec /bin/setpriv --reuid="$uid" --regid="$gid" --groups="$sock" env HOME="$HOME" "$0" "$@"
fi
# a fleet machine: its standby updates it, so this one stands aside. Asked every round, not once: a machine that joins
# or leaves the fleet (DECK_ROLE in .env.fleet, or the standby's container) gets one updater either way, with no restart
fleet() {
  r=$(grep -h '^DECK_ROLE=' .env .env.fleet 2>/dev/null | tail -1 | cut -d= -f2-)
  [ -n "$r" ] || [ -n "$(docker ps -q -f name='^concierge-standby$' 2>/dev/null)" ]
}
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
every=$(( ${DECK_UPDATE_HOURS:-12} * 3600 )) last=$(date +%s) was=
while :; do
  if fleet; then now=standby; else now=on; fi
  if [ "$now" != "$was" ]; then
    if [ $now = on ]; then echo "$(date -u): the updater is on: Update now within a minute, and an update every ${DECK_UPDATE_HOURS:-12}h"
    else echo "$(date -u): a fleet machine: its standby updates it, the updater stands aside"; fi >> "$log"
    was=$now
  fi
  sleep 60
  [ $now = on ] || continue
  if [ $(( $(date +%s) - last )) -ge "$every" ]; then
    bin/update >> "$log" 2>&1 || true; last=$(date +%s)
  else
    bin/update --if-asked >> "$log" 2>&1 || true
  fi
done
