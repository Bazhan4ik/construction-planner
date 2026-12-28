#!/bin/bash
# Double-click to start the planner in your browser. Close this window to stop it.
cd "$(dirname "$0")" || exit 1
[ -d node_modules ] || npm install
npm run dev
