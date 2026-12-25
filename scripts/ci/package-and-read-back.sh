#!/usr/bin/env bash
# 2.1.3-beta.43 (lane WEBS43): packages the app on macOS or Linux, unsigned, and
# reads its switches back (check-app-switches.mjs).
set -euo pipefail
if [ "$(uname)" = "Darwin" ]; then
  npx electron-builder --mac --dir --publish never --config.npmRebuild=false
  app="dist/mac-arm64/AI Code Conductor.app"
  # Setting the switch changes the program: the ad hoc signature is made again after it.
  codesign --verify --deep --strict "$app"
  stock=node_modules/electron/dist/Electron.app
else
  npx electron-builder --linux --dir --publish never --config.npmRebuild=false
  app=dist/linux-unpacked/claude-conductor
  stock=node_modules/electron/dist/electron
fi
node scripts/ci/check-app-switches.mjs --stock "$stock" "$app"
