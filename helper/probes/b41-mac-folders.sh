#!/bin/sh
# Probe of lane MACP41 (issue #814): which folders one process context on a Mac
# may list, read and write, and what the cheap settings reads say there. Run on
# a GitHub-hosted Mac, whose image records "full disk access for remote users"
# as refused (the switch off). No step waits longer than its alarm: macOS may
# ask on the Mac's own screen, which the context cannot see.
#   sh b41-mac-folders.sh <label> [alarm seconds]
set -u
L=$1; S=${2:-15}
say() { printf '@@%s %s: %s\n' "$L" "$1" "$2"; }
t() { s=$1; shift; perl -e 'alarm shift; exec @ARGV' "$s" "$@"; }
one() { tr '\n' ' ' | cut -c1-300; }
now() { perl -MTime::HiRes=time -e 'printf "%d", time*1000'; }
try() { a=$(now); o=$(t "$S" "$@" 2>&1); r=$?; b=$(now); printf 'exit %s in %s ms%s' "$r" "$((b-a))" "$( [ "$r" = 0 ] || printf ' (%s)' "$(printf %s "$o" | one)")"; }
for d in "$HOME/aicc-b41-plain" "$HOME/Documents" "$HOME/Desktop" "$HOME/Downloads" "$HOME/Pictures" "$HOME/Movies" "$HOME/Library/Mobile Documents" "$HOME/Library/Safari" "$HOME/Library/Application Support/com.apple.TCC" /Volumes/B41DISK; do
  n=$(printf %s "$d" | sed "s|^$HOME|~|")
  [ -d "$d" ] || { say "folder $n" "is not there (as this context sees it)"; continue; }
  say "folder $n, list" "$(try ls "$d")"
  case "$d" in */Library/*) continue;; esac
  say "folder $n, read" "$(try cat "$d/b41.txt")"
  say "folder $n, write" "$(try sh -c 'echo w > "$1" && rm -f "$1"' x "$d/b41-$L.tmp")"
done
say "login keychain" "$(try security show-keychain-info "$HOME/Library/Keychains/login.keychain-db")"
say "pmset" "$(t 15 pmset -g 2>&1 | awk '$1 ~ /^(sleep|displaysleep|disksleep|ttyskeepawake|womp|standby|autopoweroff|powernap|tcpkeepalive)$/ {printf "%s=%s ", $1, $2}')"
say "Remote Login's list" "$(t 15 dscl . -read /Groups/com.apple.access_ssh GroupMembership NestedGroups 2>&1 | one)"
say "systemsetup" "$(t 15 systemsetup -getremotelogin 2>&1 | one)"
say "FileVault" "$(t 15 fdesetup status 2>&1 | one)"
say "firewall" "$(t 15 /usr/libexec/ApplicationFirewall/socketfilterfw --getglobalstate --getblockall 2>&1 | one)"
say "admin" "$(t 15 dseditgroup -o checkmember -m "$(id -un)" admin 2>&1 | one)"
say "docker" "$(command -v docker || echo none) $(t 20 docker info --format '{{.ServerVersion}}' 2>&1 | one)"
