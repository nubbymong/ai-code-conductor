#!/usr/bin/env bash
# Probe PR5 (ADR-032, probe table; plan 2.1.3-beta.25 phase 1, aicc_planning#483).
# Runs on the test PC; the only program it starts here is ssh.
#
# QUESTION
#   On a Mac reached over SSH, with and without a desktop login: can osascript
#   (the clipboard as <<class PNGf>>, as Claude Code reads it) and NSPasteboard
#   (as Codex's arboard reads it, public.png) write and read the pasteboard from
#   the SSH session, is it the desktop user's pasteboard, and does macOS ask for
#   anything (a privacy prompt) on the way?
#
# DECISION LINE (written before measuring)
#   PR5 PASS when, from the SSH session, a PNG written to the pasteboard (once
#     by osascript, once by NSPasteboard) is read back byte for byte by both
#     readers, both with the desktop login present and with it logged out, and
#     the unified log shows no privacy (TCC) or pasteboard prompt requested for
#     those reads and writes.
#     Decides: the holder writes the macOS pasteboard for helper tabs (ADR-032
#     R6) with no prerequisite on the host.
#   PR5 FAIL when either reader or writer fails in either state, the bytes
#     differ, or a prompt is requested; the reason says which.
#     Decides: ADR-032's fallback: image paste on a macOS host needs a desktop
#     login (if only the no-login state failed) and/or a one-time prompt
#     accepted at the Mac (aicc_planning#449, if a prompt was requested), or it
#     shows as not available yet.
#   PR5 NOT RUN when the host does not answer or no desktop login is present
#     at the start (the "with" state cannot be measured).
#   What a prompt looks like ON THE SCREEN cannot be seen over SSH: that part is
#   owed to the owner at the Mac (plan n3), whatever the log says.
#   Recorded only: whether the SSH session's pasteboard is the desktop user's
#   (the desktop context, reached with `sudo launchctl asuser <uid> sudo -u
#   <user>`, reads what SSH wrote, and the change counts match), the types each
#   reader lists, the console user in each state.
#
# WHAT IT CHANGES, AND HOW IT PUTS IT BACK
#   A run folder ~/aicc-probes/pr5-<random> (removed at the end). The desktop
#   user's pasteboard: its types are recorded first; if it was empty it is
#   cleared again at the end of the first state. The second state LOGS OUT the
#   desktop session (`sudo launchctl bootout gui/<uid>`). Changed after run 1
#   (the decision line is unchanged): the host's auto-login signed the user
#   straight back in, so for the second state only the probe records
#   autoLoginUser and the loginwindow preferences' content hash, deletes
#   autoLoginUser, logs out, measures, then (from an EXIT trap) writes the same
#   value back, checks the preferences' content is as found, and restarts
#   loginwindow (`launchctl kickstart -k system/com.apple.loginwindow`) so the
#   user is signed in again as found. If the logged-out state is still not
#   reached, the line is "PR5 OWED" with the owner's step, not FAIL. No System
#   Events, and every osascript call runs under a 20 s alarm.
#
#   bash b25-PR5-macos-pasteboard.sh <user>@<host> <ssh key>
#
# The last line is the verdict: "PR5 PASS <reason>", "PR5 FAIL <reason>" or
# "PR5 NOT RUN <why>".
set -u
TARGET=${1:?target}; KEY=${2:?key}
rsh() { ssh -o BatchMode=yes -o ConnectTimeout=8 -o ServerAliveInterval=5 -o ServerAliveCountMax=6 -i "$KEY" -T "$TARGET" 'sh -s'; }
say() { printf '%s %s\n' "$(date -u +%H:%M:%S)" "$*"; }
# A 16x8 RGBA PNG (a fixed pattern), base64.
PNG_B64='iVBORw0KGgoAAAANSUhEUgAAABAAAAAICAYAAADwdn+XAAABNklEQVR42g3QkZYsQRBF0cLGwsbAwcTGwMbEwcDGxMbEh/UJgYOFDwMHCwfjExLHzgRsumsduNu2bexFSitaerEyyixH8XKWKFfJssq2SQXkhshOkzsqQpcPTBpDHkxRDnni0jnlkxDjkhcpgyXvCmgFdEdUaNpQVbp2TI2hg6mTQw9cnVNPQoNLL1KTpasCVgG7I9Zo9kTN6PbG7GDYF9OCw35wW5x2I0y47EFaZ9mrArMCU5CptGnonPTp2AzGTGbtR+1e+1l71H7VnrWv2rfNK+AfiHeav1F3un9jvhh+Z3p94C/cD07/T3hy+Y30xvLPCkQFoiFhtDjQCHosLIQRnRn1QZx4JGfsRChXDDKcFVcFsgL5QHLQ8gvNpOcdy87If8ysD/IXz8aZLyKdK3/I3Fn55A8xBCGQ/tbeBgAAAABJRU5ErkJggg=='

COMMON=$(cat <<'EOS'
set -u
t() { s=$1; shift; perl -e 'alarm shift; exec @ARGV' "$s" "$@"; }
L=$(printf '\302\253'); R=$(printf '\302\273')
UIDN=$(id -u); ME=$(id -un)
gui() { sudo -n launchctl asuser "$UIDN" sudo -n -u "$ME" "$@"; }
pbjs() { t 20 osascript -l JavaScript "$D/pb.js" "$@" 2>&1; }
gpbjs() { gui perl -e 'alarm shift; exec @ARGV' 20 osascript -l JavaScript "$D/pb.js" "$@" 2>&1; }
as_write() { t 20 osascript -e "set the clipboard to (read (POSIX file \"$1\") as ${L}class PNGf${R})" 2>&1; echo "exit $?"; }
as_read() { rm -f "$2"; t 20 osascript -e "set d to (the clipboard as ${L}class PNGf${R})" -e "set f to open for access (POSIX file \"$2\") with write permission" -e "set eof f to 0" -e "write d to f" -e "close access f" 2>&1; echo "exit $?"; }
info() { t 20 osascript -e 'clipboard info' 2>&1 | tr '\n' ' '; echo; }
same() { if [ -f "$2" ] && cmp -s "$1" "$2"; then echo same; else echo differs; fi; }
EOS
)
PBJS=$(cat <<'EOS'
ObjC.import('AppKit'); ObjC.import('Foundation');
function run(argv) {
  var pb = $.NSPasteboard.generalPasteboard;
  var op = argv[0];
  if (op === 'info') { var ty = pb.types; return JSON.stringify({ changeCount: pb.changeCount, types: ty.isNil() ? [] : ObjC.deepUnwrap(ty) }); }
  if (op === 'write') { var d = $.NSData.dataWithContentsOfFile(argv[1]); pb.clearContents; var ok = pb.setDataForType(d, 'public.png'); return JSON.stringify({ ok: ok, changeCount: pb.changeCount }); }
  if (op === 'read') { var r = pb.dataForType('public.png'); if (r.isNil()) return JSON.stringify({ png: null }); r.writeToFileAtomically(argv[1], true); return JSON.stringify({ png: r.length }); }
  if (op === 'clear') { pb.clearContents; return JSON.stringify({ changeCount: pb.changeCount }); }
  return 'unknown op';
}
EOS
)

say "PR5 probe start"
PREP=$( { echo "$COMMON"; cat <<EOS
D=\$(mktemp -d "\$HOME/aicc-probes/pr5-XXXXXX") || exit 9
echo "@@dir \$D"
printf '%s' '$PNG_B64' | base64 -D > "\$D/pic.png"
cat > "\$D/pb.js" <<'JS'
$PBJS
JS
echo "@@pic \$(shasum -a 256 "\$D/pic.png" | cut -d' ' -f1) \$(wc -c < "\$D/pic.png" | tr -d ' ') bytes"
echo "@@os \$(sw_vers -productVersion) \$(sw_vers -buildVersion)"
echo "@@console \$(stat -f%Su /dev/console)"
echo "@@t0 \$(date '+%Y-%m-%d %H:%M:%S')"
echo "@@gui-before \$(gpbjs info)"
EOS
} | rsh 2>&1) || { echo "PR5 NOT RUN the host did not answer"; exit 2; }
printf '%s\n' "$PREP"
field() { printf '%s\n' "$1" | sed -n "s/^@@$2 //p" | head -n 1; }
D=$(field "$PREP" dir); T0=$(field "$PREP" t0)
case "$D" in */aicc-probes/pr5-*) ;; *) echo "PR5 NOT RUN no run folder"; exit 2;; esac
[ "$(field "$PREP" console)" != root ] || { echo "PR5 NOT RUN no desktop login at the start (console: root)"; exit 2; }

state_run() { # label: write with each writer, read with each reader, from the SSH session
  { echo "$COMMON"; echo "D='$D'"; echo "LB='$1'"; cat <<'EOS'
echo "@@$LB-console $(stat -f%Su /dev/console)"
echo "@@$LB-ssh-info-before $(pbjs info)"
echo "@@$LB-as-write $(as_write "$D/pic.png" | tr '\n' ' ')"
echo "@@$LB-as-info $(info)"
echo "@@$LB-as-read-after-as-write $(as_read x "$D/r1.png" | tr '\n' ' ') $(same "$D/pic.png" "$D/r1.png")"
echo "@@$LB-ns-read-after-as-write $(pbjs read "$D/r2.png") $(same "$D/pic.png" "$D/r2.png")"
echo "@@$LB-ns-write $(pbjs write "$D/pic.png")"
echo "@@$LB-ns-info $(pbjs info)"
echo "@@$LB-as-read-after-ns-write $(as_read x "$D/r3.png" | tr '\n' ' ') $(same "$D/pic.png" "$D/r3.png")"
echo "@@$LB-ns-read-after-ns-write $(pbjs read "$D/r4.png") $(same "$D/pic.png" "$D/r4.png")"
if [ "$(stat -f%Su /dev/console)" != root ]; then
  echo "@@$LB-gui-info $(gpbjs info)"
  echo "@@$LB-gui-read $(gpbjs read "$D/r5.png") $(same "$D/pic.png" "$D/r5.png")"
fi
rm -f "$D"/r1.png "$D"/r2.png "$D"/r3.png "$D"/r4.png "$D"/r5.png
EOS
  } | rsh 2>&1
}
WITH=$(state_run with); printf '%s\n' "$WITH"
# put the desktop pasteboard back to empty if it was empty
if printf '%s' "$(field "$PREP" gui-before)" | grep -q '"types":\[\]'; then
  CLR=$( { echo "$COMMON"; echo "D='$D'"; echo 'echo "@@gui-clear $(gpbjs clear)"; echo "@@gui-after-clear $(gpbjs info)"'; } | rsh 2>&1); printf '%s\n' "$CLR"
fi
# (changed after run 1: the host's auto-login signed the user straight back in after the logout,
# so the logged-out half was not reached. For that half only, auto-login is turned off, and an
# EXIT trap puts the exact value back, checks the loginwindow preferences' content is as found,
# and restarts loginwindow so the user is signed in again as found.)
LW=/Library/Preferences/com.apple.loginwindow
AL0=$(printf 'sudo -n defaults read %s autoLoginUser 2>/dev/null\n' "$LW" | rsh 2>/dev/null | tr -d '\r\n')
LWDUMP0=$(printf 'sudo -n plutil -p %s.plist | shasum -a 256 | cut -d" " -f1\n' "$LW" | rsh 2>/dev/null | tr -d '\r\n')
say "auto-login before: '${AL0:-none}'; loginwindow preferences content sha256 $LWDUMP0"
ALOFF=0
restore_autologin() {
  [ "$ALOFF" = 1 ] || return 0
  ALOFF=0
  say "RESTORE: auto-login back to '$AL0', then loginwindow restarted"
  REST=$(printf 'sudo -n defaults write %s autoLoginUser -string %s; echo "@@al-after $(sudo -n defaults read %s autoLoginUser 2>&1)"; echo "@@lwdump-after $(sudo -n plutil -p %s.plist | shasum -a 256 | cut -d" " -f1)"; if [ "$(stat -f%%Su /dev/console)" = root ]; then sudo -n launchctl kickstart -k system/com.apple.loginwindow; echo "@@kickstart $?"; fi; i=0; while [ $i -lt 40 ] && [ "$(stat -f%%Su /dev/console)" = root ]; do sleep 1; i=$((i+1)); done; echo "@@console-restored $(stat -f%%Su /dev/console) after ${i} s"\n' "$LW" "'$AL0'" "$LW" "$LW" | rsh 2>&1)
  printf '%s\n' "$REST"
  ALREST="auto-login '$(field "$REST" al-after)', preferences content $( [ "$(field "$REST" lwdump-after)" = "$LWDUMP0" ] && echo 'as found' || echo 'DIFFERS from found'), console $(field "$REST" console-restored)"
  say "restore check: $ALREST"
}
trap 'restore_autologin' EXIT
say "logging out the desktop session"
if [ -n "$AL0" ]; then
  ALOFF=1
  printf 'sudo -n defaults delete %s autoLoginUser; echo "@@al-deleted $?"\n' "$LW" | rsh 2>&1
fi
OUTL=$( { echo "$COMMON"; echo 'sudo -n launchctl bootout gui/$(id -u) 2>&1; echo "@@bootout $?"; i=0; while [ $i -lt 30 ] && [ "$(stat -f%Su /dev/console)" != root ]; do sleep 1; i=$((i+1)); done; sleep 3; echo "@@console-after $(stat -f%Su /dev/console)"'; } | rsh 2>&1); printf '%s\n' "$OUTL"
WITHOUT=''
if [ "$(field "$OUTL" console-after)" = root ]; then WITHOUT=$(state_run without); printf '%s\n' "$WITHOUT"; else say "the desktop session did not end (console $(field "$OUTL" console-after))"; fi
say "reading the unified log for privacy and pasteboard prompts since $T0"
LOGS=$( { echo "$COMMON"; echo "T0='$T0'"; cat <<'EOS'
t 240 log show --start "$T0" --style compact --predicate 'subsystem == "com.apple.TCC" OR process == "tccd" OR process == "pboard" OR eventMessage CONTAINS[c] "pasteboard" OR eventMessage CONTAINS[c] "paste from"' 2>&1 | grep -i -E "prompt|alert|paste|pboard|kTCCService|auth" | grep -v -E "^Timestamp" | tail -60
echo "@@logexit $?"
EOS
} | rsh 2>&1); printf 'log lines:\n%s\n' "$LOGS"
CLEAN=$(printf 'D=%s\nrm -f -- "${D:?}/pic.png" "${D:?}/pb.js"; rm -f "$D"/r?.png 2>/dev/null; rmdir -- "${D:?}"; echo "@@dir-after $(if [ -e "$D" ]; then echo present; else echo gone; fi)"\n' "$D" | rsh 2>&1); printf '%s\n' "$CLEAN"

ok_state() { # state output -> ok / reason
  local s=$1 l=$2 bad=''
  printf '%s\n' "$s" | grep -q "^@@$l-as-write exit 0" || bad="$bad osascript write ($(field "$s" $l-as-write | cut -c1-120))"
  for k in as-read-after-as-write ns-read-after-as-write as-read-after-ns-write ns-read-after-ns-write; do
    printf '%s' "$(field "$s" $l-$k)" | grep -q 'same$' || bad="$bad $k ($(field "$s" $l-$k | cut -c1-120))"
  done
  printf '%s' "$(field "$s" $l-ns-write)" | grep -q '"ok":true' || bad="$bad NSPasteboard write ($(field "$s" $l-ns-write | cut -c1-120))"
  echo "${bad:-ok}"
}
W=$(ok_state "$WITH" with); WO=$( [ -n "$WITHOUT" ] && ok_state "$WITHOUT" without || echo 'not measured (the desktop session did not end)')
PROMPT=$(printf '%s\n' "$LOGS" | grep -i -E "prompt|alert" | grep -i -E "paste|pboard|clipboard" | head -3 | tr '\n' ' ')
GUI="desktop context read what SSH wrote: $(field "$WITH" with-gui-read | sed 's/.* //')"
restore_autologin; trap - EXIT
TAIL=''; [ "$(field "$CLEAN" dir-after)" = gone ] || TAIL=" (run folder not removed)"
[ -z "${ALREST:-}" ] || printf '%s' "$ALREST" | grep -q "auto-login '$AL0', preferences content as found, console $(field "$PREP" console)" || TAIL="$TAIL (host NOT left as found: $ALREST)"
NOTE="; $GUI; auto-login: ${ALREST:-not changed}; the screen itself is owed to the owner at the Mac (n3)"
if [ "$W" = ok ] && [ "$WO" = ok ] && [ -z "$PROMPT" ]; then echo "PR5 PASS osascript and NSPasteboard wrote and read the PNG byte for byte from SSH with the desktop login and with it logged out, and the log shows no prompt requested$NOTE$TAIL"; exit 0; fi
if [ "$W" = ok ] && [ -z "$WITHOUT" ] && [ -z "$PROMPT" ]; then echo "PR5 OWED with desktop login: ok, no prompt in the log; the logged-out half was not reached ($WO): the owner logs the test user out at the Mac and the probe runs again$NOTE$TAIL"; exit 3; fi
echo "PR5 FAIL with desktop login: $W; logged out: $WO; prompt in the log: ${PROMPT:-none}$NOTE$TAIL"
exit 1
