#!/bin/sh
# Run from a checkout of the API with both consumer repositories available.
set -eu
source_file="$(dirname "$0")/golf.ts"
for target in "${1:?web checkout}/src/lib/api/golf.ts" "${2:?mobile checkout}/src/golf.ts"; do
  if [ "${CHECK:-}" = 1 ]; then
    cmp "$source_file" "$target"
  else
    cp "$source_file" "$target"
  fi
done
