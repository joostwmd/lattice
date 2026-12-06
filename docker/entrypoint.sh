#!/bin/sh
set -eu
if [ "${1:-}" = serve ]; then
  shift
  if [ "$#" -ne 0 ]; then
    echo "Usage: lattice serve" >&2
    exit 2
  fi
  exec bun /app/dist/server/main.js
fi
exec bun /app/dist/cli/main.js "$@"
