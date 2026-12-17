#!/bin/bash
# Threadweaver launcher for macOS (and Linux): double-click this file in Finder,
# or run ./start.command in Terminal. Keep the window open while you play.
cd "$(dirname "$0")" || exit 1
printf '\033]0;Threadweaver\007' # window title

# Finder doesn't load your shell profile, so look where Node.js usually lives.
export PATH="$PATH:/usr/local/bin:/opt/homebrew/bin:$HOME/.volta/bin"
if ! command -v node >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then
  . "$HOME/.nvm/nvm.sh"
fi

if ! command -v node >/dev/null 2>&1; then
  echo
  echo "  Node.js isn't installed (or can't be found)."
  echo "  Install the LTS version from https://nodejs.org, then double-click start.command again."
  echo
  read -r -p "  Press Return to close..." _
  exit 1
fi

node server.js
status=$?
echo
read -r -p "  Threadweaver stopped. Press Return to close..." _
exit $status
