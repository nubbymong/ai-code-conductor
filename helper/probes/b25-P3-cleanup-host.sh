#!/usr/bin/env bash
# Probe P3 on a clean-up host (ADR-030, probe table; plan 2.1.3-beta.25 phase 1,
# aicc_planning#483). Runs on the test PC; the only program it starts here is ssh.
#
# QUESTION
#   On a Linux host whose logind cleans up at logout (KillUserProcesses=yes) and
#   where the user has no linger, does a holder outlive the ssh logout that
#   started it: (1) started plainly (`aicc-helper hold --detach`, as today), and
#   (2) started in a user scope of its own (`systemd-run --user --scope ...`)?
#   The earlier P3 runs measured only hosts that do not clean up.
#
# DECISION LINE (written before measuring)
#   For each route (plain, own user scope): HOLDS when the holder is alive 60 s
#   after the logout that started it in 3 of 3 runs of each form (ssh -T and
#   ssh -tt); DOES NOT HOLD when a holder is gone at 60 s in any run; CANNOT
#   MEASURE when a form has fewer than 3 started runs or a check was not read.
#   P3 PASS (clean-up host) when at least one route HOLDS.
#     Decides: beta.26 starts the holder by the route that held on hosts that
#     clean up (if only the user scope held: through `systemd-run --user
#     --scope`), and the Machines Check stops refusing SSH Persistent there.
#   P3 FAIL when neither route holds.
#     Decides: ADR-030's fallback for that host kind: it is labelled "no
#     re-attach" and resumes by conversation id; the Check keeps refusing SSH
#     Persistent where logind cleans up (as 2.1.3-beta.19 does).
#   P3 NOT RUN when the host does not answer, the settings could not be put
#     in place, or the helper is not the one named.
#   Recorded only: alive at 10 s; each holder's cgroup; logind's
#   KillUserProcesses, KillExcludeUsers and UserStopDelayUSec as read; and a
#   second phase with linger turned back ON while clean-up is still on
#   (3 plain and 3 own-user-scope ssh -T runs), which says whether a user who
#   may turn linger on can keep a holder on a clean-up host.
#
# WHAT IT CHANGES ON THE HOST, AND HOW IT PUTS IT BACK
#   As root (sudo -S, the password read once from this script's standard input
#   and written only to sudo's standard input), and nothing else as root:
#   mkdir -p /etc/systemd/logind.conf.d; tee of 90-aicc-p3-probe.conf holding
#   "[Login]" and "KillUserProcesses=yes"; systemctl kill -s HUP systemd-logind
#   (systemctl restart systemd-logind only if the HUP was not read);
#   loginctl disable-linger <user> / enable-linger <user>. The restore runs from
#   an EXIT trap, so it runs even when the probe stops early: remove the drop-in,
#   remove the folder only if it was not there before, HUP logind again, and
#   linger back to what it was. Then it checks: no drop-in, the folder as
#   before, Linger as before, KillUserProcesses as before (read from logind
#   itself), the same running user units and listening user sockets as before.
#   As the user: a run folder ~/aicc-probes/p3c-<random> with a copy of the
#   helper (checked against the SHA-256 given); every holder it started is
#   ended (only a process with its own command line), the helper's list mode
#   clears its records, and the folder is removed one name at a time.
#
#   printf '%s\n' "<sudo password>" | bash b25-P3-cleanup-host.sh <user>@<host> <helper path on the host> <sha256>
#
# The last line is the verdict: "P3 PASS <reason>", "P3 FAIL <reason>" or
# "P3 NOT RUN <why>".
set -u
TARGET=${1:?target}
HELPER_SRC=${2:?helper path on the host}
HELPER_SHA=${3:?helper sha256}
SSHO=(-o BatchMode=yes -o ConnectTimeout=8 -o ServerAliveInterval=5 -o ServerAliveCountMax=3)
IFS= read -r PW || PW=''
[ -n "$PW" ] || { echo 'P3 NOT RUN no sudo password on standard input'; exit 2; }
say() { printf '%s %s\n' "$(date -u +%H:%M:%S)" "$*"; }
rx() { ssh "${SSHO[@]}" -T "$TARGET" "$@" </dev/null; }
root() { printf '%s\n' "$PW" | ssh "${SSHO[@]}" -T "$TARGET" "sudo -S -p '' $1"; }
STATE='read-property() { busctl get-property org.freedesktop.login1 /org/freedesktop/login1 org.freedesktop.login1.Manager "$1" 2>&1 | sed "s/^[a-z]* //"; }
echo "@@kup $(read-property KillUserProcesses)"
echo "@@kex $(read-property KillExcludeUsers)"
echo "@@delay $(read-property UserStopDelayUSec)"
echo "@@linger $(loginctl show-user "$(id -un)" -p Linger --value 2>&1)"
echo "@@userstate $(loginctl show-user "$(id -un)" -p State --value 2>&1)"
echo "@@confd $(if [ -d /etc/systemd/logind.conf.d ]; then echo present; else echo absent; fi)"
echo "@@dropin $(if [ -e /etc/systemd/logind.conf.d/90-aicc-p3-probe.conf ]; then echo present; else echo absent; fi)"
echo "@@conf $(if [ -e /etc/systemd/logind.conf ]; then echo present; else echo absent; fi)"
echo "@@units $(systemctl --user list-units --type=service --state=running --no-legend --plain 2>/dev/null | cut -d" " -f1 | sort | tr "\n" " ")"
echo "@@sockets $(systemctl --user list-units --type=socket --state=listening --no-legend --plain 2>/dev/null | cut -d" " -f1 | sort | tr "\n" " ")"
echo "@@rundir $(if [ -e /tmp/aicc-$(id -u) ]; then echo present; else echo absent; fi)"
echo "@@cat $(systemd-analyze cat-config systemd/logind.conf 2>/dev/null | grep -v "^#" | grep -v "^$" | tr "\n" " ")"'
field() { printf '%s\n' "$1" | sed -n "s/^@@$2 //p" | head -n 1; }

say "P3 clean-up host probe start; target given"
BEFORE=$(rx "$STATE") || { echo "P3 NOT RUN the host did not answer"; exit 2; }
printf 'found:\n%s\n' "$BEFORE"
LINGER0=$(field "$BEFORE" linger); CONFD0=$(field "$BEFORE" confd); KUP0=$(field "$BEFORE" kup)
[ "$(field "$BEFORE" dropin)" = absent ] || { echo "P3 NOT RUN a drop-in of this probe is already there"; exit 2; }

DIR=$(rx 'd=$(mktemp -d "$HOME/aicc-probes/p3c-XXXXXX" 2>/dev/null || { mkdir -p -m 700 "$HOME/aicc-probes" && mktemp -d "$HOME/aicc-probes/p3c-XXXXXX"; }) && echo "$d"')
case "$DIR" in */aicc-probes/p3c-*) ;; *) echo "P3 NOT RUN no run folder ($DIR)"; exit 2;; esac
SHA=$(rx "cp -- '$HELPER_SRC' '$DIR/aicc-helper' && chmod 700 '$DIR/aicc-helper' && sha256sum '$DIR/aicc-helper' | cut -d' ' -f1")
VER=$(rx "'$DIR/aicc-helper' version 2>&1 | head -n 1")
say "helper copied: sha $SHA, version $VER"
HOLDERS=()   # "pid:sid:route:form:phase"
cleanup_holders() {
  local list="${HOLDERS[*]:-}"
  rx "d='$DIR'
own() { [ -r /proc/\$1/cmdline ] && tr '\\0' ' ' < /proc/\$1/cmdline | grep -qF -- \"--store \$d/store --session \$2 \"; }
for x in $list; do p=\${x%%:*}; r=\${x#*:}; s=\${r%%:*}; own \"\$p\" \"\$s\" && kill -TERM \"\$p\" 2>/dev/null; done
sleep 2
for x in $list; do p=\${x%%:*}; r=\${x#*:}; s=\${r%%:*}; own \"\$p\" \"\$s\" && kill -KILL \"\$p\" 2>/dev/null; done
sleep 1
[ -x \"\$d/aicc-helper\" ] && \"\$d/aicc-helper\" list --store \"\$d/store\" >/dev/null 2>&1
for s in /tmp/aicc-\$(id -u)/p3c-*.sock; do [ -e \"\$s\" ] && rm -f -- \"\$s\"; done
$( [ "$(field "$BEFORE" rundir)" = absent ] && echo "rmdir -- /tmp/aicc-\$(id -u) 2>/dev/null" )
rm -f -- \"\${d:?}/aicc-helper\" \"\${d:?}/store/.lock\" \"\${d:?}/store/\"*.json
[ -d \"\${d:?}/store\" ] && rmdir -- \"\${d:?}/store\"
rmdir -- \"\${d:?}\"
echo \"@@left \$(pgrep -u \$(id -u) -f -- \"\$d/\" | wc -l)\"
echo \"@@dir \$(if [ -e \"\$d\" ]; then echo present; else echo gone; fi)\""
}
APPLIED=0
restore() {
  [ "$APPLIED" = 1 ] || return 0
  APPLIED=0
  say "RESTORE: drop-in off, logind re-read, linger back to '$LINGER0'"
  root "rm -f /etc/systemd/logind.conf.d/90-aicc-p3-probe.conf"; echo "rm exit $?"
  if [ "$CONFD0" = absent ]; then root "rmdir /etc/systemd/logind.conf.d"; echo "rmdir exit $?"; fi
  root "systemctl kill -s HUP systemd-logind"; echo "hup exit $?"
  sleep 2
  if [ "$LINGER0" = yes ]; then root "loginctl enable-linger $(rx 'id -un')"; else root "loginctl disable-linger $(rx 'id -un')"; fi
  echo "linger exit $?"
  sleep 3
  AFTER=$(rx "$STATE")
  printf 'after restore:\n%s\n' "$AFTER"
  if [ "$(field "$AFTER" kup)" != "$KUP0" ]; then
    say "KillUserProcesses still $(field "$AFTER" kup) after the HUP: restarting logind (r3)"
    root "systemctl restart systemd-logind"; sleep 3; AFTER=$(rx "$STATE"); printf 'after restart:\n%s\n' "$AFTER"
  fi
  local bad=''
  for k in kup kex linger confd dropin conf units sockets rundir; do
    [ "$(field "$AFTER" $k)" = "$(field "$BEFORE" $k)" ] || bad="$bad $k(before '$(field "$BEFORE" $k)' after '$(field "$AFTER" $k)')"
  done
  RESTORED=${bad:-ok}
  say "restore check: $RESTORED"
}
trap 'restore' EXIT
trap 'exit 3' INT TERM

start_holder() { # route form sid
  local route=$1 form=$2 sid=$3 cmd out pid
  cmd="'$DIR/aicc-helper' hold --store '$DIR/store' --session $sid --away 300 --detach"
  [ "$route" = scope ] && cmd="systemd-run --user --scope --quiet --unit=aicc-$sid $cmd"
  if [ "$form" = tty ]; then out=$(ssh "${SSHO[@]}" -tt "$TARGET" "$cmd" </dev/null 2>&1); else out=$(ssh "${SSHO[@]}" -T "$TARGET" "$cmd" </dev/null 2>&1); fi
  pid=$(printf '%s\n' "$out" | tr -d '\r' | grep '^{' | sed -n 's/.*"pid": *\([0-9][0-9]*\).*/\1/p' | head -n 1)
  if [ -n "$pid" ]; then HOLDERS+=("$pid:$sid:$route:$form:$PHASE"); say "started $route $form $sid pid $pid"; else say "NOT started $route $form $sid: $(printf '%s' "$out" | tr -d '\r' | tr '\n' ' ' | cut -c1-200)"; fi
}
check_holders() { # label
  local list="${HOLDERS[*]:-}"
  rx "d='$DIR'
for x in $list; do p=\${x%%:*}; r=\${x#*:}; s=\${r%%:*}
  if [ -r /proc/\$p/cmdline ] && tr '\\0' ' ' < /proc/\$p/cmdline | grep -qF -- \"--store \$d/store --session \$s \"; then a=alive; else a=gone; fi
  cg=\$(cut -d: -f3- /proc/\$p/cgroup 2>/dev/null | head -n 1); echo \"@@$1 \$x \$a \${cg:-none}\"
done"
}

# ---- phase 1: clean-up on, linger off
APPLIED=1
say "APPLY: drop-in KillUserProcesses=yes, logind re-read, linger off"
root "mkdir -p /etc/systemd/logind.conf.d"; echo "mkdir exit $?"
{ printf '%s\n' "$PW"; printf '[Login]\nKillUserProcesses=yes\n'; } | ssh "${SSHO[@]}" -T "$TARGET" "sudo -S -p '' tee /etc/systemd/logind.conf.d/90-aicc-p3-probe.conf >/dev/null"; echo "tee exit $?"
root "systemctl kill -s HUP systemd-logind"; echo "hup exit $?"
sleep 2
USERNAME=$(rx 'id -un')
root "loginctl disable-linger $USERNAME"; echo "disable-linger exit $?"
sleep 2
APPLIEDSTATE=$(rx "$STATE; echo \"@@file \$(tr '\\n' '|' < /etc/systemd/logind.conf.d/90-aicc-p3-probe.conf)\"")
printf 'applied:\n%s\n' "$APPLIEDSTATE"
if [ "$(field "$APPLIEDSTATE" kup)" != true ]; then
  say "KillUserProcesses not read after the HUP: restarting logind (r3)"
  root "systemctl restart systemd-logind"; sleep 3
  APPLIEDSTATE=$(rx "$STATE"); printf 'applied after restart:\n%s\n' "$APPLIEDSTATE"
fi
if [ "$(field "$APPLIEDSTATE" kup)" != true ] || [ "$(field "$APPLIEDSTATE" linger)" != no ]; then
  echo "P3 NOT RUN the settings could not be put in place (KillUserProcesses $(field "$APPLIEDSTATE" kup), Linger $(field "$APPLIEDSTATE" linger))"; cleanup_holders >/dev/null; exit 2
fi
if [ "$SHA" != "$HELPER_SHA" ] || ! printf '%s' "$VER" | grep -Eq '^aicc-helper [0-9]+\.[0-9]+\.[0-9]+$'; then
  echo "P3 NOT RUN the helper is not the one named (sha $SHA, version $VER)"; cleanup_holders >/dev/null; exit 2
fi
PHASE=p1
for i in 1 2 3; do for route in plain scope; do for form in notty tty; do start_holder $route $form "p3c-$PHASE-$route-$form-$i"; done; done; done
LAST=$(date +%s)
sleep $(( LAST + 10 - $(date +%s) )); C10=$(check_holders a10); printf '%s\n' "$C10"
sleep $(( LAST + 60 - $(date +%s) )); C60=$(check_holders a60); printf '%s\n' "$C60"

verdict_route() { # route checks -> HOLDS / DOES NOT HOLD / CANNOT MEASURE
  local route=$1 form n alive60 gone60
  for form in notty tty; do
    n=$(printf '%s\n' "${HOLDERS[@]}" | grep -c ":$route:$form:p1$")
    [ "$n" -ge 3 ] || { echo "CANNOT MEASURE"; return; }
  done
  gone60=$(printf '%s\n' "$C60" | grep -E "^@@a60 [0-9]+:[^:]+:$route:[a-z]+:p1 gone" | wc -l)
  alive60=$(printf '%s\n' "$C60" | grep -E "^@@a60 [0-9]+:[^:]+:$route:[a-z]+:p1 alive" | wc -l)
  if [ "$gone60" -gt 0 ]; then echo "DOES NOT HOLD"; elif [ "$alive60" -eq 6 ]; then echo "HOLDS"; else echo "CANNOT MEASURE"; fi
}
count() { printf '%s\n' "$1" | grep -E "^@@$2 [0-9]+:[^:]+:$3:[a-z]+:$4 $5" | wc -l; }
PLAIN=$(verdict_route plain); SCOPE=$(verdict_route scope)
P1SUM="plain: $PLAIN (alive at 10 s $(count "$C10" a10 plain p1 alive) of 6, at 60 s $(count "$C60" a60 plain p1 alive) of 6); own user scope: $SCOPE (alive at 10 s $(count "$C10" a10 scope p1 alive) of 6, at 60 s $(count "$C60" a60 scope p1 alive) of 6)"
say "phase 1: $P1SUM"

# ---- phase 2 (recorded only): clean-up still on, linger back on
PHASE=p2
root "loginctl enable-linger $USERNAME"; echo "enable-linger exit $?"
sleep 2
for i in 1 2 3; do for route in plain scope; do start_holder $route notty "p3c-$PHASE-$route-notty-$i"; done; done
LAST=$(date +%s)
sleep $(( LAST + 10 - $(date +%s) )); D10=$(check_holders b10); printf '%s\n' "$D10"
sleep $(( LAST + 60 - $(date +%s) )); D60=$(check_holders b60); printf '%s\n' "$D60"
P2SUM="with linger on (recorded): plain alive at 60 s $(count "$D60" b60 plain p2 alive) of 3, own user scope $(count "$D60" b60 scope p2 alive) of 3"
say "phase 2: $P2SUM"

CLEAN=$(cleanup_holders); printf 'probe files:\n%s\n' "$CLEAN"
restore
trap - EXIT
LEFT="holders left $(field "$CLEAN" left), run folder $(field "$CLEAN" dir), settings restore: $RESTORED"
TAIL=''
[ "$(field "$CLEAN" left)" = 0 ] && [ "$(field "$CLEAN" dir)" = gone ] && [ "$RESTORED" = ok ] || TAIL=" (host NOT left as found: $LEFT)"
say "left as found: $LEFT"
if [ "$PLAIN" = HOLDS ] || [ "$SCOPE" = HOLDS ]; then echo "P3 PASS on a clean-up host (KillUserProcesses=yes, no linger) $P1SUM; $P2SUM$TAIL"; exit 0; fi
if [ "$PLAIN" = "CANNOT MEASURE" ] && [ "$SCOPE" = "CANNOT MEASURE" ]; then echo "P3 NOT RUN cannot measure: $P1SUM$TAIL"; exit 2; fi
echo "P3 FAIL on a clean-up host (KillUserProcesses=yes, no linger) $P1SUM; $P2SUM$TAIL"
exit 1
