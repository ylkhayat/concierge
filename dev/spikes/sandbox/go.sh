#!/bin/sh
# Whole spike from the host: usage go.sh [weaker]. Creates spike-sandbox-* containers/network and removes them.
cd "$(dirname "$0")"
MODE="${1:-full}"
docker build -q -t spike-sandbox:test . >/dev/null
docker network create spike-sandbox-net >/dev/null
docker run -d --name spike-sandbox-echo --network spike-sandbox-net --network-alias spike.test --network-alias other.test \
  spike-sandbox:test node /spike/echo.mjs >/dev/null
sleep 2
if [ "$MODE" = weaker ]; then
  # weaker nested mode: no --proc, so only the seccomp relaxation is needed
  SEC="--security-opt seccomp=$PWD/seccomp-bwrap.json"
else
  # full mode: also lets bwrap mount a fresh /proc
  SEC="--security-opt seccomp=$PWD/seccomp-bwrap.json --security-opt systempaths=unconfined"
fi
docker run --rm --name spike-sandbox-proof --network spike-sandbox-net $SEC spike-sandbox:test /spike/run.sh "$MODE" 2>&1
echo "=== echo server log (what the remote hosts actually received)"
docker logs spike-sandbox-echo 2>&1
docker rm -f spike-sandbox-echo >/dev/null
docker network rm spike-sandbox-net >/dev/null
