#!/bin/zsh
# Probe P13, the keychain unlock follow-up (ADR-030, probe table; plan
# 2.1.3-beta.25 phase 1, aicc_planning#483). Written after P13's run on the
# macOS 27 test VM, whose part (c) found the login keychain refusing an SSH
# session ("User interaction is not allowed", exit 36) while the test user was
# signed in at the desktop. That run did not try to unlock the keychain from
# the SSH session, so its conclusion is narrowed to "not without unlocking it"
# and this line is owed.
#
# QUESTION
#   From an SSH session on a macOS host, after `security unlock-keychain` of
#   the user's login keychain with the user's password, can that session add
#   a generic password item, read the same value back and delete it? And does
#   the unlock outlast that connection?
#
# DECISION LINE (written before measuring)
#   P13 PASS (unlock) when, in an SSH session with a terminal (ssh -tt), the
#     login keychain refuses first (show-keychain-info answers "User
#     interaction is not allowed"), then `security unlock-keychain` with the
#     user's password typed at its own prompt exits 0, and the same session
#     adds a throwaway generic password item, reads the same value back and
#     deletes it, each with exit 0.
#     Decides: a helper tab on a macOS host can use a Standard login kept in
#     the login keychain once its session unlocks that keychain; whether
#     beta.27 offers that (the password through an askpass frame, as P5's
#     sudo) or keeps the Token kind is the owner's call before it is built.
#   P13 FAIL (unlock) when the unlock is refused twice with the password
#     typed at its prompt each time (the typist confirms it was the right
#     one), or after an unlock that exited 0 the add or the read is still
#     refused.
#     Decides: P13's fallback for its part (c) stands: a helper tab on a macOS
#     host reached over SSH uses the Token kind (or another credential its
#     session can read) for Claude Code.
#   P13 NOT RUN when there is no terminal, or the keychain did not refuse
#     first (the line would not measure the unlock). A cancelled unlock
#     (Ctrl+C) ends the run with no line.
#   Recorded only: show-keychain-info before and after; with -Phase check
#   from a new connection with no terminal, whether the keychain still reads
#   as unlocked there. Not measured: Claude Code's own keychain read after the
#   unlock (it needs a real sign-in, plan n3).
#
# WHO RUNS IT
#   The password is the test user's own and is never in an argument, a file
#   or the environment: `security unlock-keychain` asks for it on the
#   terminal, and the owner types it (plan n3), or types it for the runner.
#     ssh -tt <user>@<mac> 'zsh ~/aicc-probes/b25-P13-macos-keychain-unlock.sh unlock'
#     ssh -T  <user>@<mac> 'zsh ~/aicc-probes/b25-P13-macos-keychain-unlock.sh check'
#   The item's service name is aicc-p13-unlock-probe-<random>; its value is a
#   random word, not a secret. The item is deleted in the same session, and
#   the check phase confirms no item of the probe is left. The keychain is not
#   locked again by the probe (locking it from SSH could lock it for the
#   desktop session too); its state after is recorded. The last line is the
#   verdict: "P13 PASS <reason>", "P13 FAIL <reason>" or "P13 NOT RUN <why>".
set -u
phase=${1:-unlock}
kc="$HOME/Library/Keychains/login.keychain-db"
info() { security show-keychain-info "$kc" 2>&1 | tr '\n' ' ' | cut -c1-200; }
echo "P13 unlock follow-up, phase $phase, $(date -u +%Y-%m-%dT%H:%M:%SZ), macOS $(sw_vers -productVersion) $(uname -m), console user $(stat -f %Su /dev/console)"

if [[ $phase == check ]]; then
  echo "keychain info from a new connection: $(info)"
  left=$(security dump-keychain "$kc" 2>/dev/null | grep -c 'aicc-p13-unlock-probe-')
  echo "items of the probe left in the keychain: $left"
  echo "check phase done; it records only, and the verdict is the unlock phase's last line"
  exit 0
fi

if [[ ! -t 0 ]]; then echo "P13 NOT RUN no terminal: run the unlock phase with ssh -tt"; exit 2; fi
before=$(info)
echo "keychain info before: $before"
if [[ $before != *"User interaction is not allowed"* ]]; then
  echo "P13 NOT RUN the login keychain did not refuse this session first, so the line would not measure the unlock"; exit 2
fi
u=1
for try in 1 2; do
  echo "security asks for the test user's login password next (typed, not echoed), try $try of 2"
  security unlock-keychain "$kc"; u=$?
  echo "unlock exit $u"
  (( u == 0 )) && break
done
if (( u != 0 )); then
  echo "P13 FAIL the unlock was refused twice (last exit $u; if the password was mistyped, this run does not count); keychain info after: $(info)"; exit 1
fi
svc="aicc-p13-unlock-probe-$RANDOM$RANDOM"
val="p13word$RANDOM"
security add-generic-password -s "$svc" -a probe -w "$val" "$kc" 2>&1 | cut -c1-200; a=${pipestatus[1]}
got=$(security find-generic-password -s "$svc" -a probe -w "$kc" 2>&1); r=$?
security delete-generic-password -s "$svc" -a probe "$kc" >/dev/null 2>&1; d=$?
security find-generic-password -s "$svc" -a probe "$kc" >/dev/null 2>&1; gone=$?
after=$(info)
echo "add exit $a; read exit $r, same value $([[ $got == "$val" ]] && echo yes || echo no); delete exit $d; item gone $([[ $gone -ne 0 ]] && echo yes || echo no)"
echo "keychain info after: $after"
if (( a == 0 && r == 0 && d == 0 && gone != 0 )) && [[ $got == "$val" ]]; then
  echo "P13 PASS after unlock-keychain in the SSH session (exit 0), the session added, read back and deleted a keychain item; before the unlock: $before"
  exit 0
fi
echo "P13 FAIL after an unlock that exited 0: add exit $a, read exit $r ($( [[ $got == "$val" ]] && echo same || echo "${got[1,120]}" )), delete exit $d, gone $([[ $gone -ne 0 ]] && echo yes || echo no)"
exit 1
