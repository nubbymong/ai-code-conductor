#!/bin/sh
# Lane MACP41, stage 3 (issue 813): the Windows to Linux probe's set-up, run INSIDE the
# Windows Subsystem for Linux distribution the job imported (as root, by wsl.exe). It makes
# the distribution a machine the app can add: an ssh server of its own on the loopback
# (WSL 1 shares the PC's own network address, so the model stand-in the paste check starts on
# this computer is reached at 127.0.0.1), an account the job's key signs in to, the real
# Claude Code and Codex the job downloaded and verified (npm's own tarballs, each checked
# against its pinned integrity before they got here), and the rc line the paste check's
# env file is read by. It prints what it found; it reads no secret and holds none.
#
# Usage: sh b41-wsl-setup.sh <public key file> <account> <port> <claude tarball> <codex tarball>
set -eu

KEY=$1
ACCOUNT=$2
PORT=$3
CLAUDE_TGZ=$4
CODEX_TGZ=$5

say() { printf '%s\n' "$*"; }

say "distribution: $(. /etc/os-release && printf '%s' "$PRETTY_NAME")"
say "kernel: $(uname -r)"
say "proc version: $(cut -c1-120 /proc/version)"
say "libc: $(ldd --version 2>&1 | head -n 1)"

# The ssh server: the distribution's own package, installed through its own signed archive.
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends openssh-server
say "sshd: $(/usr/sbin/sshd -V 2>&1 | head -n 1)"

# The account: a password-less one (its password field is `*`, so the ssh server takes a key for it and nothing else).
id "$ACCOUNT" >/dev/null 2>&1 || useradd -m -s /bin/bash "$ACCOUNT"
usermod -p '*' "$ACCOUNT"
install -d -m 700 -o "$ACCOUNT" -g "$ACCOUNT" "/home/$ACCOUNT/.ssh"
install -m 600 -o "$ACCOUNT" -g "$ACCOUNT" "$KEY" "/home/$ACCOUNT/.ssh/authorized_keys"
# An interactive shell reads the paste check's env file (the run writes it; ci.yml's Linux job writes the same line).
printf '%s\n' 'case $- in *i*) [ -f "$HOME/.aicc-e2e-paste-env" ] && . "$HOME/.aicc-e2e-paste-env";; esac' >> "/home/$ACCOUNT/.bashrc"
chown "$ACCOUNT:$ACCOUNT" "/home/$ACCOUNT/.bashrc"

# The assistants: the tarballs npm serves, extracted where every account can read them.
install -d -m 755 /opt/probe/claude /opt/probe/codex
tar -xzf "$CLAUDE_TGZ" -C /opt/probe/claude
tar -xzf "$CODEX_TGZ" -C /opt/probe/codex
chmod -R a+rX /opt/probe
CLAUDE_BIN=$(find /opt/probe/claude -maxdepth 3 -type f -name claude | head -n 1)
CODEX_BIN=$(find /opt/probe/codex -maxdepth 6 -type f -name codex | head -n 1)
[ -n "$CLAUDE_BIN" ] && [ -n "$CODEX_BIN" ] || { say "no claude or no codex binary in the tarballs"; exit 1; }
chmod 755 "$CLAUDE_BIN" "$CODEX_BIN"
say "claude binary: $CLAUDE_BIN"
say "codex binary: $CODEX_BIN"
printf '%s\n' "$CLAUDE_BIN" > /opt/probe/claude.path
printf '%s\n' "$CODEX_BIN" > /opt/probe/codex.path

# The ssh server's own configuration: the loopback, one port, key sign-in only.
ssh-keygen -A
mkdir -p /run/sshd
cat > /etc/ssh/sshd_config.probe <<CONF
Port $PORT
ListenAddress 127.0.0.1
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
AuthorizedKeysFile .ssh/authorized_keys
AllowTcpForwarding no
UsePAM no
StrictModes no
LogLevel DEBUG2
PidFile /run/sshd-probe.pid
CONF
/usr/sbin/sshd -t -f /etc/ssh/sshd_config.probe
# A heartbeat the Windows side holds open by one ssh session: if the instance ends, the last second it wrote is when.
cat > /opt/probe/hb.sh <<'HB'
#!/bin/sh
while :; do
  { date +%T.%N; ps -eo pid,ppid,etime,stat,cmd | head -40; } > /tmp/hb.last
  date +%T >> /tmp/hb.log
  sleep 1
done
HB
chmod 755 /opt/probe/hb.sh
say "set up"
