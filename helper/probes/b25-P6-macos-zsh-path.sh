#!/usr/bin/env bash
# Probe P6 on a macOS host (ADR-030, probe table; plan 2.1.3-beta.25 phase 1,
# aicc_planning#483). Runs on the test PC; the only program it starts here is ssh.
#
# QUESTION
#   On macOS with zsh as the login shell: is the PATH of an ssh exec the same as
#   the login PATH, and do claude, codex and node resolve to the same file (or to
#   none) in both?
#
# DECISION LINE (written before measuring)
#   P6 PASS (SAME) when the exec's PATH and the PATH of the login shell started
#     from that exec with -l hold the same entries in the same order once
#     repeats are dropped, and claude, codex and node each resolve to the same
#     file (or to none) in both (the earlier Linux probe's line).
#     Decides: a launch by exec on macOS needs no login-shell lookup.
#   P6 FAIL (DIFFERS) otherwise, with what differs.
#     Decides: ADR-030's fallback, as on Linux: CLI paths come from a login-shell
#     lookup (`$SHELL -il`) recorded by the machine's Check, and the launch goes
#     through the login shell (D8).
#   P6 NOT RUN when either PATH was not read.
#   Recorded only: the interactive login shell (-il), which shell files exist
#   (by name, never their contents), and the user's login shell.
#
# It reads only; it writes nothing on the host.
#
#   bash b25-P6-macos-zsh-path.sh <user>@<host> <ssh key>
#
# The last line is the verdict: "P6 PASS <reason>", "P6 FAIL <reason>" or
# "P6 NOT RUN <why>".
set -u
TARGET=${1:?target}; KEY=${2:?key}
LOOK='echo "@@T-path $PATH"; for c in claude codex node; do echo "@@T-$c $(command -v "$c" 2>/dev/null)"; done'
OUT=$(ssh -o BatchMode=yes -o ConnectTimeout=8 -i "$KEY" -T "$TARGET" "S=\$(dscl . -read /Users/\$(id -un) UserShell | cut -d' ' -f2)
echo \"@@shell \$S\"
echo \"@@files \$(for f in .zshenv .zprofile .zshrc .zlogin .profile; do [ -e \"\$HOME/\$f\" ] && printf '%s ' \"\$f\"; done)\"
$(printf '%s' "$LOOK" | sed 's/T-/exec-/g')
\"\$S\" -lc '$(printf '%s' "$LOOK" | sed 's/T-/login-/g')' </dev/null 2>/dev/null
\"\$S\" -ilc '$(printf '%s' "$LOOK" | sed 's/T-/ilogin-/g')' </dev/null 2>/dev/null" </dev/null 2>&1) || { echo "P6 NOT RUN the host did not answer"; exit 2; }
printf '%s\n' "$OUT"
field() { printf '%s\n' "$OUT" | sed -n "s/^@@$1 //p" | head -n 1; }
dedupe() { printf '%s' "$1" | tr ':' '\n' | awk 'NF && !seen[$0]++' | tr '\n' ':'; }
EP=$(field exec-path); LP=$(field login-path); IP=$(field ilogin-path)
[ -n "$EP" ] && [ -n "$LP" ] || { echo "P6 NOT RUN a PATH was not read (exec '$EP', login '$LP')"; exit 2; }
diff=''
[ "$(dedupe "$EP")" = "$(dedupe "$LP")" ] || diff="$diff PATH (exec $(dedupe "$EP") vs -l $(dedupe "$LP"))"
for c in claude codex node; do
  [ "$(field exec-$c)" = "$(field login-$c)" ] || diff="$diff $c (exec '$(field exec-$c)' vs -l '$(field login-$c)')"
done
rec="-il: claude '$(field ilogin-claude)', codex '$(field ilogin-codex)', PATH $( [ "$(dedupe "$IP")" = "$(dedupe "$LP")" ] && echo 'as -l' || echo "$(dedupe "$IP")"); shell $(field shell); shell files: $(field files)"
if [ -z "$diff" ]; then echo "P6 PASS SAME on macOS: exec and -l PATH alike and claude, codex, node resolve alike (claude '$(field exec-claude)', codex '$(field exec-codex)'); $rec"; exit 0; fi
echo "P6 FAIL DIFFERS on macOS:$diff; $rec"
exit 1
