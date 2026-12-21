#!/bin/sh
# Turns the PNGs of dev/docs/shots.mjs (and the conductor and assistant shots) into docs/img/*.webp.
#   sh dev/docs/optimize.sh <shots dir> <conductor dir> <assistant dir>     (needs cwebp)
# conductor/assistant dirs: CD_SHOTS / AC_SHOTS of dev/preview/conductor.mjs and assistant.mjs, run once per theme
set -eu
out="$(dirname "$0")/../../docs/img"
mkdir -p "$out"
for t in dark light; do
  for n in inbox work-activity board explain check plans design agents machines advanced-board skill skill-plan skill-change phone-prs phone-pr; do
    cwebp -quiet -q 82 -m 6 "$1/$n-$t.png" -o "$out/$n-$t.webp"
  done
  cwebp -quiet -q 82 -m 6 "$1/settings-$t.png" -o "$out/settings-basic-$t.webp"
  cwebp -quiet -q 82 -m 6 "$2/needs-press-1440-$t.png" -o "$out/conductor-$t.webp"
  cwebp -quiet -q 82 -m 6 "$3/done-1440-$t.png" -o "$out/assistant-$t.webp"
done
