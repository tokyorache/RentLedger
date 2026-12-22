#!/bin/sh
set -eu
REPO_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
cd "$REPO_ROOT"
PYTHON_BIN="${PYTHON_BIN:-/opt/homebrew/bin/python3}"
exec "$PYTHON_BIN" prototypes/market/collect.py "$@"
