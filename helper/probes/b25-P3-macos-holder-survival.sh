#!/usr/bin/env bash
# Probe P3 on a macOS host (ADR-030, probe table; plan 2.1.3-beta.25 phase 1,
# aicc_planning#483). Runs on the test PC; the only program it starts here is ssh.
#
# QUESTION
#   On macOS (no logind; zsh as the login shell), does a holder started over ssh
#   with `aicc-helper hold --detach` outlive the ssh logout that started it, with
#   a terminal (ssh -tt) and without one (ssh -T)?
#
# DECISION LINE (written before measuring)
#   P3 PASS (HOLDS) when the holder is alive 60 s after the logout that started
#     it in 3 of 3 runs of each form (ssh -T and ssh -tt).
#     Decides: macOS hosts (2.1.3-beta.27) run sessions through the holder with
#     re-attach, as Linux hosts that do not clean up do; no launchd job is needed.
#   P3 FAIL (DOES NOT HOLD) when a holder is gone at 60 s in any run.
#     Decides: ADR-030's fallback: that host kind is labelled "no re-attach" and
#     resumes by conversation id (or the holder is started through launchd,
#     planned again in beta.27).
#   P3 NOT RUN (CANNOT MEASURE) when a form has fewer than 3 started runs, a
#     check was not read, or the helper is not the one named.
#   Recorded only: alive at 10 s; each holder's parent pid, process group and
#   session id (ps), and the console user.
#
# WHAT IT DOES AND LEAVES
#   Makes ~/aicc-probes/p3m-<random> on the host, copies the helper given there
#   (an absolute path on the host, checked against the SHA-256 given), starts six
#   holders one ssh session each, checks them at 10 s and 60 s after the last
#   logout, then ends each holder (only a process with its own command line),
#   runs the helper's list mode to clear its records, removes the helper's socket
#   folder only if it was not there before and is empty, and removes the run
#   folder one name at a time, then checks nothing of the run is left.
#
#   bash b25-P3-macos-holder-survival.sh <user>@<host> <ssh key> <helper path on the host> <sha256>
#
# The last line is the verdict: "P3 PASS <reason>", "P3 FAIL <reason>" or
# "P3 NOT RUN <why>".
set -u
TARGET=${1:?target}; KEY=${2:?key}; HELPER_SRC=${3:?helper}; HELPER_SHA=${4:?sha256}
SSHO=(-o BatchMode=yes -o ConnectTimeout=8 -o ServerAliveInterval=5 -o ServerAliveCountMax=3 -i "$KEY")
rx() { ssh "${SSHO[@]}" -T "$TARGET" "$@" </dev/null; }
say() { printf '%s %s\n' "$(date -u +%H:%M:%S)" "$*"; }
field() { printf '%s\n' "$1" | sed -n "s/^@@$2 //p" | head -n 1; }

say "P3 macOS probe start"
PREP=$(rx "d=\$(mktemp -d \"\$HOME/aicc-probes/p3m-XXXXXX\") || exit 9
cp -- '$HELPER_SRC' \"\$d/aicc-helper\" && chmod 700 \"\$d/aicc-helper\"
echo \"@@dir \$d\"
echo \"@@sha \$(shasum -a 256 \"\$d/aicc-helper\" | cut -d' ' -f1)\"
echo \"@@version \$(\"\$d/aicc-helper\" version 2>&1 | head -n 1)\"
echo \"@@os \$(sw_vers -productVersion) \$(uname -m)\"
echo \"@@shell \$(dscl . -read /Users/\$(id -un) UserShell | cut -d' ' -f2)\"
echo \"@@console \$(stat -f%Su /dev/console)\"
for r in /tmp/aicc-\$(id -u) \"\${TMPDIR:-/tmp}aicc-\$(id -u)\"; do echo \"@@rundir \$r \$(if [ -e \"\$r\" ]; then echo present; else echo absent; fi)\"; done") || { echo "P3 NOT RUN the host did not answer"; exit 2; }
printf '%s\n' "$PREP"
DIR=$(field "$PREP" dir)
case "$DIR" in */aicc-probes/p3m-*) ;; *) echo "P3 NOT RUN no run folder"; exit 2;; esac
HOLDERS=()
cleanup() {
  local list="${HOLDERS[*]:-}"
  rx "d='$DIR'
own() { ps -p \"\$1\" -o command= 2>/dev/null | grep -qF -- \"--store \$d/store --session \$2 \"; }
for x in $list; do p=\${x%%:*}; r=\${x#*:}; s=\${r%%:*}; own \"\$p\" \"\$s\" && kill -TERM \"\$p\" 2>/dev/null; done
sleep 2
for x in $list; do p=\${x%%:*}; r=\${x#*:}; s=\${r%%:*}; own \"\$p\" \"\$s\" && kill -KILL \"\$p\" 2>/dev/null; done
sleep 1
[ -x \"\$d/aicc-helper\" ] && \"\$d/aicc-helper\" list --store \"\$d/store\" >/dev/null 2>&1
for e in $(printf '%s ' "${ENDPOINTS[@]:-}"); do case \"\$e\" in */p3m-*.sock) rm -f -- \"\$e\";; esac; done
rm -f -- \"\${d:?}/aicc-helper\" \"\${d:?}/store/.lock\"
[ -d \"\${d:?}/store\" ] && find \"\${d:?}/store\" -maxdepth 1 -type f -name '*.json' -exec rm -f {} +
[ -d \"\${d:?}/store\" ] && rmdir -- \"\${d:?}/store\"
rmdir -- \"\${d:?}\"
$(printf '%s\n' "$PREP" | sed -n 's/^@@rundir \(.*\) absent$/rmdir -- "\1" 2>\/dev\/null/p')
echo \"@@left \$(pgrep -f -- \"\$d/\" | wc -l | tr -d ' ')\"
echo \"@@dirgone \$(if [ -e \"\$d\" ]; then echo no; else echo yes; fi)\"
$(printf '%s\n' "$PREP" | sed -n 's/^@@rundir \(.*\) \(absent\|present\)$/echo "@@rundirafter \1 $(if [ -e "\1" ]; then echo present; else echo absent; fi)"/p')"
}
ENDPOINTS=()
if [ "$(field "$PREP" sha)" != "$HELPER_SHA" ] || ! printf '%s' "$(field "$PREP" version)" | grep -Eq '^aicc-helper [0-9]+\.[0-9]+\.[0-9]+$'; then
  HOLDERS=(); C=$(cleanup); echo "P3 NOT RUN the helper is not the one named"; exit 2
fi
for i in 1 2 3; do for form in notty tty; do
  sid="p3m-$form-$i"
  cmd="'$DIR/aicc-helper' hold --store '$DIR/store' --session $sid --away 300 --detach"
  if [ "$form" = tty ]; then out=$(ssh "${SSHO[@]}" -tt "$TARGET" "$cmd" </dev/null 2>&1); else out=$(ssh "${SSHO[@]}" -T "$TARGET" "$cmd" </dev/null 2>&1); fi
  line=$(printf '%s\n' "$out" | tr -d '\r' | grep '^{' | head -n 1)
  pid=$(printf '%s' "$line" | sed -n 's/.*"pid": *\([0-9][0-9]*\).*/\1/p')
  ep=$(printf '%s' "$line" | sed -n 's/.*"endpoint": *"\([^"]*\)".*/\1/p')
  if [ -n "$pid" ]; then HOLDERS+=("$pid:$sid:$form"); [ -n "$ep" ] && ENDPOINTS+=("$ep"); say "started $form $sid pid $pid endpoint ${ep:+set}"; else say "NOT started $form $sid: $(printf '%s' "$out" | tr -d '\r' | tr '\n' ' ' | cut -c1-200)"; fi
done; done
LAST=$(date +%s)
check() {
  local list="${HOLDERS[*]:-}"
  rx "d='$DIR'
for x in $list; do p=\${x%%:*}; r=\${x#*:}; s=\${r%%:*}
  c=\$(ps -p \"\$p\" -o command= 2>/dev/null)
  case \"\$c\" in *\"--store \$d/store --session \$s \"*) a=alive;; *) a=gone;; esac
  echo \"@@$1 \$x \$a \$(ps -p \"\$p\" -o ppid=,pgid=,sess= 2>/dev/null | tr -s ' ')\"
done"
}
sleep $(( LAST + 10 - $(date +%s) )); C10=$(check a10); printf '%s\n' "$C10"
sleep $(( LAST + 60 - $(date +%s) )); C60=$(check a60); printf '%s\n' "$C60"
CL=$(cleanup); printf '%s\n' "$CL"
n() { printf '%s\n' "$1" | grep -E "^@@$2 [0-9]+:[^:]+:$3 $4" | wc -l | tr -d ' '; }
TAIL=''
[ "$(field "$CL" left)" = 0 ] && [ "$(field "$CL" dirgone)" = yes ] || TAIL=" (host NOT left as found: holders left $(field "$CL" left), run folder gone $(field "$CL" dirgone))"
for f in notty tty; do
  [ "$(printf '%s\n' "${HOLDERS[@]:-}" | grep -c ":$f$")" -ge 3 ] || { echo "P3 NOT RUN fewer than 3 holders started with ssh $f$TAIL"; exit 2; }
done
SUM="ssh -T alive at 10 s $(n "$C10" a10 notty alive) of 3, at 60 s $(n "$C60" a60 notty alive) of 3; ssh -tt alive at 10 s $(n "$C10" a10 tty alive) of 3, at 60 s $(n "$C60" a60 tty alive) of 3"
if [ "$(n "$C60" a60 notty gone)" -gt 0 ] || [ "$(n "$C60" a60 tty gone)" -gt 0 ]; then echo "P3 FAIL on macOS $(field "$PREP" os), DOES NOT HOLD: $SUM$TAIL"; exit 1; fi
if [ "$(n "$C60" a60 notty alive)" = 3 ] && [ "$(n "$C60" a60 tty alive)" = 3 ]; then echo "P3 PASS on macOS $(field "$PREP" os), HOLDS: $SUM$TAIL"; exit 0; fi
echo "P3 NOT RUN cannot measure: $SUM$TAIL"; exit 2
