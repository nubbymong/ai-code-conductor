#!/usr/bin/env bash
# The older askpass rule (2.1.3-beta.39, lane LEG39, PR 5), probed on a real
# OpenSSH older than 8.4 (Ubuntu 20.04's, 8.2p1, in a container) against a real
# password sshd on this runner.
#
# The question: does an ssh older than 8.4, which ignores SSH_ASKPASS_REQUIRE,
# run the program SSH_ASKPASS names when NO TERMINAL is attached and DISPLAY is
# set? If it does, a password sign-in through the app's askpass works on such an
# ssh on macOS and Linux with two things the app adds to that one ssh: a
# non-empty DISPLAY, and a start of the ssh in a session of its own (no
# controlling terminal). If it does not, the tab says Update ssh, with Check.
#
# Cases, each against the same sshd, which takes a password and no key:
#   A  the container's ssh is older than 8.4 (the version it prints).
#   B  no terminal, DISPLAY set: the askpass runs once, at ssh's own password
#      prompt, and the ssh signs in.
#   C  no terminal, DISPLAY not set (the control): the askpass is never run and
#      the ssh does not sign in, so DISPLAY is what B needed.
#   D  a terminal attached, DISPLAY set (the control): the askpass is never run,
#      so the app's ssh must have no terminal (E).
#   E  on the runner itself, under a terminal of its own: a child that Node
#      starts with detached: true has no controlling terminal and one started
#      without it has (the property the app's start of that ssh relies on).
# The password is random, masked, in a file only its reader opens, and in no
# argument, no variable and no log line. The askpass here is a shell script, as
# the other checks' askpass of this file's kind are: what is probed is the
# older ssh's rule, which does not depend on the program it starts (the
# session helper's askpass mode is the same program on every ssh).
set -euo pipefail
umask 077

ROOT="${RUNNER_TEMP:-${TMPDIR:-/tmp}}"
D="$(mktemp -d "$ROOT/askpass-older-ssh-XXXXXX")"
USER_NAME=aicc-probe
PORT=2224
IMAGE=aicc-older-ssh
FAILS=0
say() { printf '%s\n' "$*"; }
fail() { printf '::error::%s\n' "$*"; FAILS=$((FAILS + 1)); }

cleanup() {
  set +e
  if sudo test -f "$D/sshd.pid"; then sudo kill "$(sudo cat "$D/sshd.pid")" 2>/dev/null || true; fi
  docker rm -f aicc-older-ssh-tty >/dev/null 2>&1
  sudo userdel -r "$USER_NAME" >/dev/null 2>&1
  sudo rm -rf -- "${D:?}"
}
trap cleanup EXIT

# --- a throwaway account and a password sshd on 127.0.0.1 -------------------
PW="$(openssl rand -hex 24)"
echo "::add-mask::$PW"
sudo useradd -m -s /bin/sh "$USER_NAME"
printf '%s:%s\n' "$USER_NAME" "$PW" | sudo chpasswd
printf '%s' "$PW" > "$D/password"
unset PW
ssh-keygen -t ed25519 -N '' -f "$D/hostkey" -q
cat > "$D/sshd_config" <<EOF
Port $PORT
ListenAddress 127.0.0.1
HostKey $D/hostkey
PidFile $D/sshd.pid
AllowUsers $USER_NAME
PasswordAuthentication yes
PubkeyAuthentication no
KbdInteractiveAuthentication no
PermitEmptyPasswords no
AllowTcpForwarding no
UsePAM no
StrictModes no
LogLevel VERBOSE
EOF
SSHD="$(command -v sshd || echo /usr/sbin/sshd)"
# An sshd that keeps per-source penalties (OpenSSH 9.8+) would hold back the cases that fail on purpose.
if sudo "$SSHD" -t -f "$D/sshd_config" -o PerSourcePenalties=no 2>/dev/null; then echo 'PerSourcePenalties no' >> "$D/sshd_config"; fi
sudo "$SSHD" -t -f "$D/sshd_config"
sudo "$SSHD" -f "$D/sshd_config" -E "$D/sshd.log"
for _ in $(seq 1 20); do nc -z 127.0.0.1 "$PORT" && break; sleep 0.5; done
nc -z 127.0.0.1 "$PORT" || { sudo cat "$D/sshd.log" 2>/dev/null || true; fail "the password sshd did not start"; exit 1; }
ssh-keyscan -p "$PORT" -t ed25519 127.0.0.1 2>/dev/null > "$D/known_hosts"
grep -q "^\[127\.0\.0\.1\]:$PORT " "$D/known_hosts" || { fail "the password sshd's host key was not read"; exit 1; }

# --- the askpass: answers ssh's own password prompt only, and logs the prompt ---
cat > "$D/askpass.sh" <<'EOF'
#!/bin/sh
printf '%s\n' "$1" >> /probe/prompts
case "$1" in
  *"'s password: "*) exec cat /probe/password ;;
  *) exit 1 ;;
esac
EOF
chmod 700 "$D/askpass.sh"

# --- the older ssh: Ubuntu 20.04's own client, in a container sharing this network ---
docker build -q -t "$IMAGE" - <<'EOF'
FROM ubuntu:20.04
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends openssh-client >/dev/null && rm -rf /var/lib/apt/lists/*
EOF

# ssh's arguments as the app gives one password sign-in (ssh-exec.ts execArgv), the host key known and checked.
SSH_ARGS=(-F /dev/null -a -x -T -e none -o BatchMode=no -o NumberOfPasswordPrompts=1 -o PreferredAuthentications=publickey,password
  -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/probe/known_hosts -o GlobalKnownHostsFile=/dev/null -o ConnectTimeout=10
  -p "$PORT" -l "$USER_NAME" -- 127.0.0.1 'echo PASSWORD_OK')

# run_case NAME DOCKER_FLAGS... : one ssh in the container, its prompts logged in $D/prompts; prints what ssh printed.
run_case() {
  local name="$1"; shift
  : > "$D/prompts"
  timeout -k 5 40 docker run --rm --name "aicc-older-ssh-$name" --network host -v "$D:/probe" -e SSH_ASKPASS=/probe/askpass.sh -e SSH_ASKPASS_REQUIRE=force "$@" "$IMAGE" ssh "${SSH_ARGS[@]}" < /dev/null 2>"$D/stderr-$name" || true
}
prompts() { grep -c "'s password: " "$D/prompts" || true; }

VERSION_LINE="$(docker run --rm "$IMAGE" ssh -V 2>&1)"
say "A: the container's ssh: $VERSION_LINE"
if [[ "$VERSION_LINE" =~ OpenSSH_([0-9]+)\.([0-9]+) ]]; then
  MAJOR="${BASH_REMATCH[1]}"; MINOR="${BASH_REMATCH[2]}"
  if [ "$MAJOR" -lt 8 ] || { [ "$MAJOR" -eq 8 ] && [ "$MINOR" -lt 4 ]; }; then say "A: pass, OpenSSH $MAJOR.$MINOR is older than 8.4"; else fail "A: the container's ssh is OpenSSH $MAJOR.$MINOR, not older than 8.4, so this probe proves nothing"; fi
else
  fail "A: the container's ssh printed no version"
fi

OUT_B="$(run_case b -e DISPLAY=aicc-askpass:0)"
N_B="$(prompts)"
say "B: no terminal, DISPLAY set: printed '${OUT_B##*$'\n'}', askpass run $N_B time(s)"
if [ "${OUT_B##*$'\n'}" = PASSWORD_OK ] && [ "$N_B" = 1 ]; then say "B: pass"; else fail "B: the older ssh did not run the askpass once and sign in with no terminal and DISPLAY set"; cat "$D/stderr-b" | head -20; fi

OUT_C="$(run_case c)"
N_C="$(prompts)"
say "C: no terminal, no DISPLAY: printed '${OUT_C##*$'\n'}', askpass run $N_C time(s)"
if [ "${OUT_C##*$'\n'}" != PASSWORD_OK ] && [ "$N_C" = 0 ]; then say "C: pass (the control: nothing ran the askpass)"; else fail "C: the control signed in, or ran the askpass, with no DISPLAY"; fi

# D: a terminal attached (-t: a pseudo-terminal, with nothing to type into it). ssh asks that terminal, never the askpass.
: > "$D/prompts"
OUT_D="$(timeout -k 5 30 docker run -t --rm --name aicc-older-ssh-tty --network host -v "$D:/probe" -e SSH_ASKPASS=/probe/askpass.sh -e SSH_ASKPASS_REQUIRE=force -e DISPLAY=aicc-askpass:0 "$IMAGE" ssh "${SSH_ARGS[@]}" < /dev/null 2>/dev/null || true)"
docker rm -f aicc-older-ssh-tty >/dev/null 2>&1 || true
N_D="$(prompts)"
say "D: a terminal attached, DISPLAY set: printed '$(printf '%s' "$OUT_D" | tail -n 1 | tr -d '\r')', askpass run $N_D time(s)"
if ! printf '%s' "$OUT_D" | grep -q PASSWORD_OK && [ "$N_D" = 0 ]; then say "D: pass (the control: a terminal keeps the askpass from running)"; else fail "D: the control signed in, or ran the askpass, with a terminal attached"; fi

# E: Node's detached: true on a runner that has a terminal (script gives one).
cat > "$D/detached.cjs" <<'EOF'
const { spawn } = require('child_process')
const reads = (opts) => new Promise((resolve) => {
  const c = spawn('sh', ['-c', '{ true < /dev/tty; } 2>/dev/null && echo TTY || echo NOTTY'], { stdio: ['pipe', 'pipe', 'pipe'], ...opts })
  let out = ''
  c.stdout.on('data', (d) => { out += d })
  c.on('close', () => resolve(out.trim()))
})
;(async () => {
  const attached = await reads({})
  const detached = await reads({ detached: true })
  process.stdout.write(`E-RESULT attached=${attached} detached=${detached}\n`)
})()
EOF
E_OUT="$(script -qec "node $D/detached.cjs" /dev/null < /dev/null 2>&1 | tr -d '\r' | grep '^E-RESULT' || true)"
say "E: $E_OUT"
if [ "$E_OUT" = "E-RESULT attached=TTY detached=NOTTY" ]; then say "E: pass"; else fail "E: a child started with detached: true still has a controlling terminal, or one started without it has none"; fi

if [ "$FAILS" -ne 0 ]; then say "probe: $FAILS case(s) failed"; exit 1; fi
say "probe: the older askpass rule holds on OpenSSH $MAJOR.$MINOR (cases A to E)"
