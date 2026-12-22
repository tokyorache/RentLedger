#!/bin/sh
set -eu
REPO=$(CDPATH= cd -- "$(dirname -- "$0")/../../.." && pwd)
SOURCE="$REPO/prototypes/market/schedule/com.rentledger.market.collect.plist"
TARGET="$HOME/Library/LaunchAgents/com.rentledger.market.collect.plist"
USER_UID=$(id -u)
mkdir -p "$HOME/Library/LaunchAgents"
sed "s|__REPO__|$REPO|g" "$SOURCE" > "$TARGET"
launchctl bootout "gui/$USER_UID/com.rentledger.market.collect" >/dev/null 2>&1 || true
launchctl bootstrap "gui/$USER_UID" "$TARGET"
launchctl print "gui/$USER_UID/com.rentledger.market.collect" | head -18
