#!/usr/bin/env bash
# Probe of lane MACP41 (issue #814): what a Mac's privacy switch for remote
# users, its sleep settings and its desktop login do to an ssh session and to a
# process that outlived one. Only on a GitHub-hosted Mac, a throwaway machine:
# it takes privacy grants away with tccutil (it never gives one), changes the
# sleep timer and puts it back. b41-mac-paste-ci.yml runs it in a job of its own.
#   bash b41-mac-privacy.sh <probe folder> <folder for the readings>
set -u
[ "${GITHUB_ACTIONS:-}" = true ] && [ "${RUNNER_ENVIRONMENT:-}" = github-hosted ] && [ "$(uname -s)" = Darwin ] || { echo "a GitHub-hosted Mac only"; exit 2; }
B=$1; OUT=$2; mkdir -p "$OUT"; here=$(cd "$(dirname "$0")" && pwd)
say() { printf '@@%s: %s\n' "$1" "$2"; }
me=$(id -un); uid=$(id -u)
s() { ssh -o BatchMode=yes -o ConnectTimeout=10 "$me@127.0.0.1" "$@"; }
db="/Library/Application Support/com.apple.TCC/TCC.db"
rows() { for d in "$db" "$HOME/$db"; do echo "-- $d" | sed "s|$HOME|~|"; sudo sqlite3 "$d" "select service, client, auth_value, auth_reason from access where client like '%sshd%' or client like '%aicc%' or service='kTCCServiceSystemPolicyAllFiles' or service like 'kTCCServiceSystemPolicy%Folder' order by service, client" 2>&1; done; }

echo "== the Mac"
say os "$(sw_vers -productVersion) $(sw_vers -buildVersion) $(uname -m)"
say SIP "$(csrutil status)"
say "the job's manager" "$(launchctl managername)"
say "who runs the job" "$(ps -axo pid=,ppid=,user=,command= | grep -iE 'hosted-compute|Runner\.(Listener|Worker)|provjob' | grep -v grep | cut -c1-150)"
say "that service in the desktop's domain" "$(launchctl print "gui/$uid" 2>/dev/null | grep -iE 'hca|actions|runner|provjob' | head -n 5)"
say "that service in the system's domain" "$(sudo launchctl print system 2>/dev/null | grep -iE 'hca|actions|runner|provjob' | head -n 5)"
echo "== the privacy rows as the image has them (auth_value 0 refused, 2 allowed)"; rows

echo "== where pboard is offered"
f=/System/Library/LaunchAgents/com.apple.pboard.plist
plutil -p "$f" 2>&1 | head -n 40
say "in gui/$uid" "$(launchctl print "gui/$uid" 2>/dev/null | grep -iE 'pboard|pasteboard' | tr -s ' \t' ' ' | head -n 8)"
say "in user/$uid" "$(launchctl print "user/$uid" 2>/dev/null | grep -iE 'pboard|pasteboard' | tr -s ' \t' ' ' | head -n 8)"

echo "== A. the switch off, as the image records it (refused)"
s "sh '$B/b41-mac-folders.sh' switch-off" 2>&1

# The same, from a process that outlived its ssh connection.
outlived() { # label
  rm -f "$B/outlived-$1".*
  s "perl -e 'use POSIX; fork and exit; setsid; open STDIN, q(/dev/null); open STDOUT, q(>), shift; open STDERR, q(>&STDOUT); exec @ARGV' '$B/outlived-$1.out' sh -c 'i=0; while [ ! -e \"$B/outlived-$1.go\" ] && [ \$i -lt 300 ]; do sleep 0.2; i=\$((i+1)); done; sh \"$B/b41-mac-folders.sh\" $1 20; echo done > \"$B/outlived-$1.done\"'"
  while pgrep -f "sshd.*$me@" >/dev/null; do sleep 0.2; done
  say "$1, sshd processes of the account before it starts" "$(pgrep -fl "sshd.*$me@" || echo none)"
  touch "$B/outlived-$1.go"
  i=0; while [ ! -e "$B/outlived-$1.done" ] && [ $i -lt 900 ]; do sleep 0.5; i=$((i+1)); done
  cat "$B/outlived-$1.out"
}
outlived switch-off-outlived

# The control: does this Mac guard those folders at all? A program no privacy row
# knows, started by launchd and so answering for itself, then the same over ssh.
echo "== A2. the control"
cc -o "$B/b41-reads" "$here/b41-mac-reads.c" && chmod 755 "$B/b41-reads"
guarded() { printf '%s\n' "$HOME/Library/Application Support/com.apple.TCC" "$HOME/Library/Safari" "$HOME/Documents" "$HOME/Desktop" "$HOME/Downloads"; }
sudo log stream --level debug --style compact --predicate 'process == "tccd"' > "$OUT/tccd-stream.txt" 2>/dev/null & stream=$!
control() { # label: the same program as a launchd agent of the desktop's user
  p="$B/b41-control.plist"; rm -f "$B/control-$1.out"
  { echo '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>Label</key><string>b41.control</string><key>RunAtLoad</key><true/>'
    echo "<key>StandardOutPath</key><string>$B/control-$1.out</string><key>ProgramArguments</key><array><string>$B/b41-reads</string><string>$1</string><string>8</string>"
    guarded | sed 's|.*|<string>&</string>|'; echo '</array></dict></plist>'; } > "$p"
  launchctl bootstrap "gui/$uid" "$p"
  i=0; while [ "$(grep -c '@@' "$B/control-$1.out" 2>/dev/null)" != 5 ] && [ $i -lt 120 ]; do sleep 0.5; i=$((i+1)); [ $i = 12 ] && screencapture -x "$OUT/control-$1.png" 2>/dev/null; done
  launchctl bootout "gui/$uid/b41.control" 2>/dev/null
  cat "$B/control-$1.out"
}
control launchd
guarded | sed "s|.*|'&'|" | tr '\n' ' ' > "$B/guarded.txt"
s "'$B/b41-reads' ssh 8 $(cat "$B/guarded.txt")" 2>&1

echo "== B. nobody has answered for remote users yet: the grants and refusals taken away"
say "tccutil for the one row" "$(sudo tccutil reset SystemPolicyAllFiles com.apple.sshd-keygen-wrapper 2>&1)"
if sudo sqlite3 "$db" "select 1 from access where service='kTCCServiceSystemPolicyAllFiles' and client like '%sshd%'" 2>/dev/null | grep -q 1; then say "tccutil for the service" "$(sudo tccutil reset SystemPolicyAllFiles 2>&1)"; fi
rows
T0=$(date '+%Y-%m-%d %H:%M:%S')
for d in Documents Desktop Downloads; do
  a=$(date +%s)
  s "perl -e 'alarm 25; exec @ARGV' ls \"\$HOME/$d\"" > "$OUT/undecided-$d.txt" 2>&1 & p=$!
  # A dialog needs a moment to draw; the read itself ends this at its alarm or its answer.
  i=0; while kill -0 $p 2>/dev/null && [ $i -lt 12 ]; do sleep 0.5; i=$((i+1)); done
  if kill -0 $p 2>/dev/null; then screencapture -x "$OUT/undecided-$d.png" 2>/dev/null; say "undecided, ~/$d" "still waiting after 6 s; the screen is undecided-$d.png"; fi
  wait $p; say "undecided, ~/$d" "exit $? after $(( $(date +%s) - a )) s: $(tr '\n' ' ' < "$OUT/undecided-$d.txt" | cut -c1-200)"
done
s "sh '$B/b41-mac-folders.sh' undecided 8" 2>&1
s "'$B/b41-reads' ssh-undecided 8 $(cat "$B/guarded.txt")" 2>&1
sudo kill "$stream" 2>/dev/null; sudo pkill -f 'log stream --level debug --style compact' 2>/dev/null
say "tccd, what it was asked" "$(grep -ciE 'AUTHREQ|sshd|b41' "$OUT/tccd-stream.txt") lines of $(wc -l < "$OUT/tccd-stream.txt" | tr -d ' ')"
grep -iE 'b41|sshd' "$OUT/tccd-stream.txt" | grep -iE 'AUTHREQ_(ATTRIBUTION|RESULT|SUBJECT|PROMPT)|SystemPolicy' | cut -c1-360 | head -n 24
rows
log show --start "$T0" --style compact --predicate 'subsystem == "com.apple.TCC"' 2>/dev/null | grep -iE 'PROMPT|AUTHREQ_ATTRIBUTION|sshd' | cut -c1-420 | sort -u -k5 | tail -n 40 > "$OUT/undecided-tcc-log.txt"
say "TCC's own log" "$(wc -l < "$OUT/undecided-tcc-log.txt" | tr -d ' ') lines kept"; head -n 25 "$OUT/undecided-tcc-log.txt"

echo "== C. sleep: does a terminal of an ssh session, or of a process that outlived one, keep the Mac awake?"
pmset -g custom
was=$(pmset -g custom | awk '$1=="sleep"{print $2; exit}')
sudo pmset -a sleep 60
asserts() { pmset -g assertions 2>&1 | grep -iE 'tty|PreventUserIdleSystemSleep|PreventSystemSleep|InternalPreventSleep' | tr -s ' ' | head -n 12; }
say "assertions, no ssh terminal" "$(asserts)"
ssh -tt -o BatchMode=yes "$me@127.0.0.1" 'i=0; while [ $i -lt 40 ]; do echo tick; sleep 0.5; i=$((i+1)); done' >/dev/null 2>&1 & p=$!
while ! pgrep -f "sshd.*$me@tty" >/dev/null && kill -0 $p 2>/dev/null; do sleep 0.2; done
i=0; while kill -0 $p 2>/dev/null && ! asserts | grep -qi tty && [ $i -lt 30 ]; do sleep 0.5; i=$((i+1)); done
say "assertions, an ssh terminal printing" "$(asserts)"
wait $p
# A holder's own terminal, after its connection is gone: setsid, then a terminal of its own, printing.
s "perl -e 'use POSIX; fork and exit; setsid; open STDIN, q(/dev/null); open STDOUT, q(>/dev/null); open STDERR, q(>&STDOUT); exec @ARGV' sh '$B/b41-mac-kept-tty.sh'"
i=0; while ! pgrep -f 'script -q /dev/null perl' >/dev/null && [ $i -lt 100 ]; do sleep 0.2; i=$((i+1)); done
i=0; while ! asserts | grep -qi tty && pgrep -f 'script -q /dev/null perl' >/dev/null && [ $i -lt 50 ]; do sleep 0.5; i=$((i+1)); done
say "assertions, a kept terminal printing with no ssh connection" "$(asserts) | sshd of the account: $(pgrep -f "sshd.*$me@" | wc -l | tr -d ' ') | its terminal: $(ps -axo tty=,command= | grep '[p]erl -e $|' | head -n 1 | cut -c1-40)"
say "who, as the system's login records have it" "$(who | tr '\n' ' ')"
pkill -f 'script -q /dev/null perl'
sudo pmset -a sleep "${was:-0}"; say "the sleep timer is back at" "$(pmset -g custom | awk '$1=="sleep"{print $2; exit}')"
say "with nothing held" "$(asserts)"

echo "== D. an account with no desktop login: can the pasteboard service be had without root, and does an older process see it come and go?"
n=aiccnogui; X=$B/box-old; sudo rm -rf "$X"; mkdir -p "$X"; chmod 777 "$X"
[ -x "$B/pb" ] || rustc --edition 2021 -C opt-level=s -o "$B/pb" "$here/b41-mac-pasteboard.rs" 2>"$OUT/rustc.txt"
chmod 755 "$B/pb" "$B"/b41-mac-*.sh
sn() { ssh -o BatchMode=yes -o ConnectTimeout=10 "$n@127.0.0.1" "$@"; }
sn "perl -e 'use POSIX; fork and exit; setsid; open STDIN, q(/dev/null); open STDOUT, q(>/dev/null); open STDERR, q(>&STDOUT); exec @ARGV' sh '$B/b41-mac-old.sh' '$B' '$X'"
round() { touch "$X/$1.go"; i=0; while [ ! -e "$X/$1.done" ] && [ $i -lt 120 ]; do sleep 0.5; i=$((i+1)); done; say "$2" ""; sed 's/^/@@  /' "$X/$1.out"; }
round 1 "no service yet, the older process"
say "the system's own agent into user/<uid>, by that account" "$(sn 'launchctl bootstrap user/$(id -u) /System/Library/LaunchAgents/com.apple.pboard.plist; echo "exit $?"' 2>&1 | tr '\n' ' ')"
if ! sn 'launchctl print user/$(id -u)/com.apple.pboard' >/dev/null 2>&1; then
  say "the same agent from a copy marked Background" "$(sn 'mkdir -p ~/b41 && cp /System/Library/LaunchAgents/com.apple.pboard.plist ~/b41/pboard.plist && chmod u+w ~/b41/pboard.plist && plutil -replace LimitLoadToSessionType -string Background ~/b41/pboard.plist && launchctl bootstrap user/$(id -u) ~/b41/pboard.plist; echo "exit $?"' 2>&1 | tr '\n' ' ')"
fi
say "in its user domain now" "$(sn 'launchctl print user/$(id -u)' 2>/dev/null | grep -iE 'pboard|pasteboard' | tr -s ' \t\n' ' ' | cut -c1-400)"
round 2 "after that, the older process"
say "taken away again" "$(sn 'launchctl bootout user/$(id -u)/com.apple.pboard; echo "exit $?"' 2>&1 | tr '\n' ' ')"
round 3 "with it gone, the older process"
echo end > "$X/4.go"

echo "== E. the desktop's screen locked, its user still signed in"
locked() { ioreg -n Root -d1 -a 2>/dev/null | grep -A1 'CGSSessionScreenIsLocked' | tail -n 1 | tr -d ' \t'; }
say "locked before" "$(locked || true)"
python3 -I -c 'import ctypes; print(ctypes.CDLL("/System/Library/PrivateFrameworks/login.framework/Versions/Current/login").SACLockScreenImmediate())'
i=0; while [ -z "$(locked)" ] && [ $i -lt 40 ]; do sleep 0.5; i=$((i+1)); done
say "locked now" "$(locked)"
X=$B/box-lock; rm -rf "$X"; mkdir -p "$X"; chmod 777 "$X"; touch "$X/1.go"; echo end > "$X/2.go"
s "sh '$B/b41-mac-old.sh' '$B' '$X'"; sed 's/^/@@locked, /' "$X/1.out"
screencapture -x "$OUT/locked.png" 2>/dev/null; true
