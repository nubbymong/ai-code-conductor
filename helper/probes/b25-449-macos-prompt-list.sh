#!/usr/bin/env bash
# The aicc_planning#449 prompt list on a macOS host, as far as SSH can see it
# (plan 2.1.3-beta.25 phase 1, aicc_planning#483). Runs on the test PC; the only
# program it starts here is ssh. It only reads on the host.
#
# QUESTION
#   Which macOS prompts do the session helper, Claude Code and Codex raise on a
#   Mac host at install, at first run and at first paste, when they arrive and
#   run over SSH as the app puts them there (copied, not downloaded by a
#   browser)?
#
# DECISION LINE (written before measuring)
#   What SSH can see is recorded for each program: a quarantine flag (Gatekeeper
#   asks at first run only for a quarantined file), its signature and team, the
#   Gatekeeper assessment, and every privacy (TCC) or Gatekeeper (syspolicyd)
#   request in the unified log since the setup of this run that names the
#   program or osascript.
#   "449 PASS" is not possible from SSH: a prompt shows on the Mac's screen, and
#   nothing over SSH sees or answers it. The line is therefore
#   "449 OWED <the screen checks>", listing for each program and moment what SSH
#   saw and what the owner checks at the Mac (plan n3).
#   Decides: the list the owner works through at the Mac before macOS hosts
#   (2.1.3-beta.27) and the Mac-permissions work (aicc_planning#447/#448/#449)
#   are built. A program SSH already shows as quarantined, unsigned with no
#   team, or rejected by Gatekeeper goes on the list as a prompt to expect.
#   "449 NOT RUN" when the host does not answer or a program is missing.
#
#   bash b25-449-macos-prompt-list.sh <user>@<host> <ssh key>
set -u
TARGET=${1:?target}; KEY=${2:?key}
OUT=$(ssh -o BatchMode=yes -o ConnectTimeout=8 -o ServerAliveInterval=5 -o ServerAliveCountMax=12 -i "$KEY" -T "$TARGET" 'sh -s' <<'EOS' 2>&1
t() { s=$1; shift; perl -e 'alarm shift; exec @ARGV' "$s" "$@"; }
H="$HOME/aicc-probes/aicc-helper"
C=$(readlink "$HOME/.local/bin/claude" 2>/dev/null || echo "$HOME/.local/bin/claude")
X="$HOME/.local/bin/codex"
for p in "helper:$H" "claude:$C" "codex:$X"; do
  n=${p%%:*}; f=${p#*:}
  [ -x "$f" ] || { echo "@@missing $n"; continue; }
  echo "@@$n-quarantine $(xattr -p com.apple.quarantine "$f" 2>/dev/null || echo none)"
  echo "@@$n-sign $(codesign -dv --verbose=2 "$f" 2>&1 | grep -E '^(Authority|TeamIdentifier|Signature|Identifier|Runtime Version|Notarization)' | tr '\n' ';')"
  echo "@@$n-gatekeeper $(t 60 spctl -a -t exec -vv "$f" 2>&1 | tr '\n' ';')"
done
S=$(cat "$HOME/aicc-probes/setup-start" 2>/dev/null)
S_LOCAL=$(date -j -u -f '%Y-%m-%dT%H:%M:%SZ' "$S" '+%s' 2>/dev/null); S_LOCAL=$(date -r "${S_LOCAL:-0}" '+%Y-%m-%d %H:%M:%S')
echo "@@since $S ($S_LOCAL local)"
t 240 log show --start "$S_LOCAL" --style compact --predicate '(subsystem == "com.apple.TCC" OR process == "tccd" OR process == "syspolicyd" OR process == "UserNotificationCenter") AND (eventMessage CONTAINS[c] "aicc-helper" OR eventMessage CONTAINS[c] "/claude" OR eventMessage CONTAINS[c] "codex-cli" OR eventMessage CONTAINS[c] ".local/bin/codex" OR eventMessage CONTAINS[c] "osascript")' 2>&1 \
  | grep -v -E '^Timestamp' | sed -E 's/^([0-9-]+ [0-9:.]+) +[A-Za-z]+ +([a-zA-Z]+)\[[0-9:a-f]+\]/\1 \2/' | cut -c1-330 | tail -80 > "$HOME/aicc-probes/449-log.txt"
echo "@@logexit $?"
echo "@@log-lines $(wc -l < "$HOME/aicc-probes/449-log.txt" | tr -d ' ')"
# (fix after run 1: the word "prompt" alone matched every system request; now only lines naming
# these programs are kept, and prompt decisions are counted among them)
echo "@@prompt-lines $(grep -i -E 'prompt|alert|UserNotificationCenter' "$HOME/aicc-probes/449-log.txt" | grep -v -c "Platform binary prompting is 'Deny'")"
echo "@@services $(grep -o 'service=kTCCService[A-Za-z]*' "$HOME/aicc-probes/449-log.txt" | sort | uniq -c | tr -s ' ' | tr '\n' ';')"
sed 's/^/@@log /' "$HOME/aicc-probes/449-log.txt"
rm -f "$HOME/aicc-probes/449-log.txt"
EOS
) || { echo "449 NOT RUN the host did not answer"; exit 2; }
printf '%s\n' "$OUT"
field() { printf '%s\n' "$OUT" | sed -n "s/^@@$1 //p" | head -n 1; }
printf '%s\n' "$OUT" | grep -q '^@@missing' && { echo "449 NOT RUN missing: $(field missing)"; exit 2; }
seen() { # program -> what SSH saw
  local n=$1 q g s
  q=$(field "$n-quarantine"); g=$(field "$n-gatekeeper" | cut -d';' -f1-2); s=$(field "$n-sign" | grep -o 'TeamIdentifier=[^;]*' || true)
  echo "$n: quarantine ${q}; ${s:-no team}; gatekeeper '${g}'"
}
echo "449 OWED SSH saw: $(seen helper) | $(seen claude) | $(seen codex) | prompt lines in the log since setup: $(field prompt-lines), TCC services named: $(field services). Owner at the Mac (n3): with the test user signed in, for each of the helper, Claude Code and Codex, note any dialog at first run started from the app's helper tab, then at first image paste (Ctrl+V with a picture), and whether 'Paste from other apps' or a Gatekeeper dialog appears; then sign in to Claude Code twice with two config folders and list both keychain items (P13)"
exit 3
