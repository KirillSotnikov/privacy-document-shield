#!/usr/bin/env bash
# Cold local-only OCR run with external network blocked at the OS level.
#
# `unshare --net` puts the preview server and the browser in a fresh Linux
# network namespace that contains only a loopback interface: any non-loopback
# connection fails, while 127.0.0.1 stays reachable. This is stronger than
# browser "offline" mode (which also blocks localhost).
# Requires unprivileged user namespaces (Fedora default; Ubuntu 24.04 may
# restrict them via AppArmor) and the `ip` tool.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
npm run build:test-faults
exec unshare --map-root-user --net bash -c '
  ip link set lo up
  export PDS_EGRESS_BLOCKED=1
  npx playwright test --project=offline
'
