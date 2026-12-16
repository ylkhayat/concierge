#!/bin/sh
# Runs inside the spike container as the unprivileged `node` user. usage: run.sh [weaker]
# The container's trust store does not know the test CA: the proxy (this process) gets it through NODE_EXTRA_CA_CERTS.
cd /spike
export NODE_EXTRA_CA_CERTS=/spike/pki/ca.crt
[ "${1:-}" = weaker ] && export WEAKER=1
exec node proof.mjs
