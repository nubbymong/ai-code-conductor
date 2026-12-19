#!/usr/bin/env bash
# Probe of lane MACP41 (issue #814): which settings of a Linux host the app
# could read over ssh with no prompt, as an account with nothing granted and as
# the runner's own, and how long each takes. On a GitHub-hosted Linux runner
# only: it starts the distribution's own ssh server (its stock settings, login
# sessions and all) and makes one throwaway account.
#   bash b41-linux-setup-reads.sh
set -uo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] && [ "${RUNNER_ENVIRONMENT:-}" = github-hosted ] && [ "$(uname -s)" = Linux ] || { echo "a GitHub-hosted Linux runner only"; exit 2; }
me=$(id -un); u=aiccplain
mkdir -p ~/.ssh; chmod 700 ~/.ssh; chmod go-w ~
[ -e ~/.ssh/id_ed25519 ] || ssh-keygen -t ed25519 -N '' -f ~/.ssh/id_ed25519 -q
cat ~/.ssh/id_ed25519.pub >> ~/.ssh/authorized_keys; chmod 600 ~/.ssh/authorized_keys
sudo useradd -m -s /bin/bash "$u"
sudo install -d -o "$u" -g "$u" -m 700 "/home/$u/.ssh"; sudo install -o "$u" -g "$u" -m 600 ~/.ssh/id_ed25519.pub "/home/$u/.ssh/authorized_keys"
command -v sshd >/dev/null || [ -x /usr/sbin/sshd ] || sudo apt-get install -y -qq openssh-server >/dev/null
sudo systemctl start ssh
for i in $(seq 1 40); do nc -z 127.0.0.1 22 && break; sleep 0.25; done
. /etc/os-release; echo "@@linux: $PRETTY_NAME, $(sudo sshd -T 2>/dev/null | grep -i '^usepam')"
for a in "$u" "$me"; do
  while IFS='|' read -r name body; do
    [ -n "$name" ] || continue
    t=$(date +%s%N)
    out=$(ssh -n -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new "$a@127.0.0.1" "$body" 2>&1); r=$?
    printf '@@linux %s, %s: %s | exit %s in %s ms\n' "$([ "$a" = "$me" ] && echo 'the runner account' || echo 'a plain account')" "$name" "$(printf %s "$out" | tr '\n' ' ' | cut -c1-240)" "$r" "$(( ($(date +%s%N) - t) / 1000000 ))"
  done <<'R'
ends processes at logout (read today)|loginctl show-session -p KillUserProcesses --value; loginctl show-session -p KillExcludeUsers --value
linger (read today)|loginctl show-user "$(id -un)" -p Linger --value
the session logind gave this login|echo "${XDG_SESSION_ID:-none} $(cat /proc/self/cgroup | tail -n 1)"
sleeps when idle, logind|loginctl show-session -p IdleAction --value; loginctl show-session -p IdleActionUSec --value
sleep masked|systemctl show sleep.target suspend.target -p LoadState --value
sleeps when idle, the GNOME login screen's and the user's own|gsettings get org.gnome.settings-daemon.plugins.power sleep-inactive-ac-type
lid or battery|ls /sys/class/power_supply 2>/dev/null | head -n 4; loginctl show-session -p HandleLidSwitch --value
ssh server starts with the machine|systemctl is-enabled ssh sshd ssh.socket 2>&1
container engine for this account|docker version --format '{{.Server.Version}}'; echo "podman: $(command -v podman || echo none)"
in the docker group|id -nG
clipboard programs|command -v xclip wl-paste || echo none
home folder shared or not|stat -f -c %T "$HOME"
R
done
