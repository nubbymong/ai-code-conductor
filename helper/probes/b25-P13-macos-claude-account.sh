#!/usr/bin/env bash
# Probe P13 (ADR-030, probe table; plan 2.1.3-beta.25 phase 1, aicc_planning#483).
# Runs on the test PC; the only program it starts here is ssh.
#
# QUESTION
#   On macOS: with CLAUDE_CONFIG_DIR naming a per-account config folder, where
#   does Claude Code keep its account file (.claude.json); does its keychain item
#   name depend on that folder (so two folders keep two items); and can the login
#   keychain be read and written from an SSH session, as a helper tab would need?
#
# DECISION LINE (written before measuring)
#   P13 PASS when (a) a Claude Code run with CLAUDE_CONFIG_DIR=<folder> writes
#     its .claude.json inside <folder> and changes no ~/.claude.json, (b) Claude
#     Code's keychain service name is built from the config folder (read from
#     its binary: a suffix derived from CLAUDE_CONFIG_DIR), and (c) a probe item
#     added to the login keychain from the SSH session reads back and is deleted.
#     Decides: Standard login by config folder on macOS (D-accounts), one folder
#     and one keychain item per account, readable by a helper tab over SSH.
#   P13 FAIL when the account file lands outside the folder, the service name is
#     one fixed name for every folder, or the keychain cannot be written or read
#     from SSH; the reason says which.
#     Decides: ADR-030's fallback: macOS multi-account is delivered by the Token
#     kind only (and, if only (c) failed, a macOS host's helper tab cannot use a
#     Standard login kept in the keychain without a desktop session).
#   P13 NOT RUN when the host does not answer or Claude Code is not installed.
#   OWED either way: (b) measured with two real sign-ins (two folders, then
#   `security find-generic-password` for each item), which needs the owner to
#   sign in at the Mac (plan n3). The probe never signs in.
#   Recorded only: the files the run made in the folder and in ~; the login
#   keychain's state as `security show-keychain-info` reports it; the console
#   user.
#
# WHAT IT DOES AND LEAVES
#   A run folder ~/aicc-probes/p13-<random> holding the config folder. Claude
#   Code runs once, `claude -p` with a made-up API key and ANTHROPIC_BASE_URL on a
#   closed loopback port (no network, no account), under a 30 s alarm. The probe
#   item "aicc-p13-probe" is added, read and deleted; the probe checks it is gone.
#   ~/.claude.json and ~/.claude are compared by hash and listing before and
#   after. The run folder is removed.
#
#   bash b25-P13-macos-claude-account.sh <user>@<host> <ssh key>
#
# The last line is the verdict: "P13 PASS <reason>", "P13 FAIL <reason>" or
# "P13 NOT RUN <why>".
set -u
TARGET=${1:?target}; KEY=${2:?key}
rsh() { ssh -o BatchMode=yes -o ConnectTimeout=8 -o ServerAliveInterval=5 -o ServerAliveCountMax=6 -i "$KEY" -T "$TARGET" 'sh -s'; }
OUT=$(rsh <<'EOS' 2>&1
set -u
t() { s=$1; shift; perl -e 'alarm shift; exec @ARGV' "$s" "$@"; }
C="$HOME/.local/bin/claude"
[ -x "$C" ] || { echo "@@noclaude"; exit 0; }
D=$(mktemp -d "$HOME/aicc-probes/p13-XXXXXX") || exit 9
mkdir -p "$D/cfgA"
echo "@@console $(stat -f%Su /dev/console)"
echo "@@claude $("$C" --version 2>&1 | head -1)"
snap() { echo "$(shasum -a 256 "$HOME/.claude.json" 2>/dev/null | cut -d' ' -f1) | $(find "$HOME/.claude" -type f 2>/dev/null | sort | xargs -I{} sh -c 'echo "$(stat -f %m "{}") {}"' 2>/dev/null | shasum -a 256 | cut -d' ' -f1)"; }
echo "@@home-before $(snap)"
cd "$D" || exit 9
CLAUDE_CONFIG_DIR="$D/cfgA" ANTHROPIC_API_KEY=p13-probe-placeholder-not-a-key ANTHROPIC_BASE_URL=http://127.0.0.1:9 DISABLE_AUTOUPDATER=1 DISABLE_TELEMETRY=1 DISABLE_ERROR_REPORTING=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 \
  t 30 "$C" -p "p13 probe" </dev/null > "$D/run.out" 2>&1
echo "@@run-exit $?"
echo "@@run-out $(head -c 300 "$D/run.out" | tr '\n' ' ')"
echo "@@cfgA-files $(cd "$D/cfgA" && find . -maxdepth 2 | sort | tr '\n' ' ')"
echo "@@cfgA-account-file $(if [ -f "$D/cfgA/.claude.json" ]; then echo present; else echo absent; fi)"
echo "@@home-after $(snap)"
# fixed-string filters, then perl cuts the text around each "-credentials" by index (fix after run 1:
# a bounded-repetition grep -o over the 200 MB binary ran for minutes)
# (fix after run 2: the name is a template, `Claude Code${...}${e}${r}`, so the text is found by the
# function around "OAUTH_FILE_SUFFIX" rather than by the words "Claude Code" next to "-credentials")
t 120 sh -c 'strings -n 6 "$1" | grep -F -e "OAUTH_FILE_SUFFIX" | grep -F -e "CLAUDE_SECURESTORAGE_CONFIG_DIR"' x "$(readlink "$C" || echo "$C")" 2>/dev/null \
  | perl -ne 'my $p = 0; while (($p = index($_, "OAUTH_FILE_SUFFIX}", $p)) >= 0) { my $s = $p > 300 ? $p - 300 : 0; my $c = substr($_, $s, 360); $c =~ s/[\r\n]//g; print "$c\n"; $p += 17 }' \
  | sort -u | head -3 > "$D/service.txt"
echo "@@service-strings $(grep -c . "$D/service.txt") function(s) found"
echo "@@service-code $(tr '\n' '|' < "$D/service.txt" | cut -c1-1200)"
echo "@@keychains $(security list-keychains -d user 2>&1 | tr -d ' "' | tr '\n' ' ')"
echo "@@keychain-info $(t 20 security show-keychain-info "$HOME/Library/Keychains/login.keychain-db" 2>&1 | tr '\n' ' ')"
# (fix after run 2: each exit is security's own, not the pipe's)
o=$(t 20 security add-generic-password -s aicc-p13-probe -a "$(id -un)" -w p13-probe-value -U 2>&1); r=$?; echo "@@kc-add $(printf '%s' "$o" | tr '\n' ' ') exit $r"
o=$(t 20 security find-generic-password -s aicc-p13-probe -w 2>&1); r=$?; echo "@@kc-read $(printf '%s' "$o" | tr '\n' ' ') exit $r"
o=$(t 20 security delete-generic-password -s aicc-p13-probe 2>&1); r=$?; echo "@@kc-delete $(printf '%s' "$o" | grep -v -E 'keychain:|class:|attributes:|0x|"' | tr '\n' ' ') exit $r"
echo "@@kc-gone $(t 20 security find-generic-password -s aicc-p13-probe >/dev/null 2>&1; echo $?)"
echo "@@kc-claude-item $(t 20 security find-generic-password -s 'Claude Code-credentials' >/dev/null 2>&1; echo $?)"
cd "$HOME" && rm -rf -- "${D:?}"
echo "@@dir-after $(if [ -e "$D" ]; then echo present; else echo gone; fi)"
EOS
) || { echo "P13 NOT RUN the host did not answer"; exit 2; }
printf '%s\n' "$OUT"
field() { printf '%s\n' "$OUT" | sed -n "s/^@@$1 //p" | head -n 1; }
printf '%s\n' "$OUT" | grep -q '^@@noclaude' && { echo "P13 NOT RUN Claude Code is not installed"; exit 2; }
A=ok; B=ok; Ck=ok
[ "$(field cfgA-account-file)" = present ] || A="no .claude.json in the folder"
[ "$(field home-before)" = "$(field home-after)" ] || A="$A; ~/.claude.json or ~/.claude changed"
SC=$(field service-code)
if [ -z "$SC" ]; then B="not read (the naming function was not found in the binary)"
elif printf '%s' "$SC" | grep -q -F 'CLAUDE_CONFIG_DIR' && printf '%s' "$SC" | grep -q -F 'sha256' && printf '%s' "$SC" | grep -q -F 'Claude Code${'; then B=ok
else B="one fixed name: the naming function reads no config folder"; fi
Ck=''
printf '%s' "$(field kc-add)" | grep -q ' exit 0$' || Ck="add from SSH: $(field kc-add | cut -c1-120)"
printf '%s' "$(field kc-read)" | grep -q '^p13-probe-value exit 0$' || Ck="${Ck:+$Ck; }read from SSH: $(field kc-read | cut -c1-120)"
[ "$(field kc-gone)" != 0 ] || Ck="${Ck:+$Ck; }the probe item is still there"
Ck=${Ck:-ok}
TAIL=''; [ "$(field dir-after)" = gone ] || TAIL=" (run folder not removed)"
[ "$(field kc-gone)" != 0 ] || TAIL="$TAIL (host NOT left as found: probe keychain item remains)"
REC="console user $(field console); keychain info: $(field keychain-info | cut -c1-120); two real sign-ins owed (n3)"
if [ "$A" = ok ] && [ "$B" = ok ] && [ "$Ck" = ok ]; then echo "P13 PASS the account file stays in the config folder, the keychain service name is built from it (read from the binary), and the login keychain was written and read from SSH; $REC$TAIL"; exit 0; fi
echo "P13 FAIL (a) account file: $A; (b) service name: $B; (c) keychain over SSH: $Ck; $REC$TAIL"
exit 1
