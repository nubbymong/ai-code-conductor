#!/bin/bash
# linux-assistants.sh: what the walks machines and remote-sessions of the
# Feature Guide run on, inside the Linux that linux-machine.cjs imports on a
# GitHub-hosted Windows runner (WSL 1).
#
#   linux-assistants.sh install <folder> <port>  once: the ssh server, node, the
#                                                two stand-ins as claude and codex
#   linux-assistants.sh reset <folder> <theme>   before each walk: the account anew
#
# <folder> holds what Windows fetched, with SHA256SUMS naming each file. Nothing
# is used before every file is what that list says. Run anywhere else, it does
# nothing.
set -euo pipefail

refuse() { echo "linux-assistants: refusing: $*" >&2; exit 3; }

# Every file of <folder> is what SHA256SUMS there says, or nothing goes on.
check_files() {
  ( cd "$1" && sha256sum --strict --quiet -c SHA256SUMS ) || refuse 'a file is not what SHA256SUMS says'
}

# The processes of <account> are ended, and nothing goes on while one of them is
# still there: asked every tenth of a second, for 10 seconds at most. pgrep ends
# with 1 when it found none; any code but that and 0 says it could not ask.
end_processes() {
  local who=$1 asked=0 found
  pkill -KILL -u "$who" || true
  while :; do
    found=0
    pgrep -u "$who" > /dev/null || found=$?
    case $found in
      0) ;;
      1) return 0 ;;
      *) refuse "could not ask whether a process of $who was still there (pgrep ended with $found)" ;;
    esac
    asked=$((asked + 1))
    [ "$asked" -le 100 ] || refuse "a process of $who was still there 10 seconds after it was ended"
    sleep 0.1
  done
}

# Read by another bash (the test), it gives the functions above and does nothing.
[ "${BASH_SOURCE[0]}" = "$0" ] || return 0

[ "${GITHUB_ACTIONS:-}" = true ] || refuse 'not a GitHub Actions job'
[ "${RUNNER_ENVIRONMENT:-}" = github-hosted ] || refuse 'not a GitHub-hosted runner'
[ -d /mnt/c/hostedtoolcache ] || refuse 'the Windows drive has no tool cache of a hosted image'
grep -qi microsoft /proc/version 2>/dev/null || refuse 'not the Linux inside Windows'
[ "$(id -u)" = 0 ] || refuse 'not the root of its own Linux'

what=${1:-}
from=${2:-}
[ -n "$from" ] && [ -d "$from" ] || refuse 'no folder of files'
check_files "$from"

# The account is outside /home.
user=dev
home=/srv/dev
name=studio

# The app reads two things of a Linux machine that WSL 1 cannot answer as a
# server would: it runs no logind, and its kernel release names WSL, so the app
# would say its sessions end with WSL and keep none. The walks' machine stands for
# a plain Ubuntu server, so these two answer as one does: logind with Ubuntu's
# defaults, and a generic kernel release. The sessions there do go on while this
# Linux runs, which is what the pictures show.
stand_in_for_the_system() {
  cat > /usr/local/bin/loginctl <<'STAND_IN'
#!/bin/sh
case "$*" in
  *KillUserProcesses*) echo no ;;
  *KillExcludeUsers*) echo root ;;
  *Linger*) echo no ;;
  *) exit 1 ;;
esac
STAND_IN
  cat > /usr/local/bin/uname <<'STAND_IN'
#!/bin/sh
[ "$*" = "-r" ] && { echo 6.8.0-50-generic; exit 0; }
exec /usr/bin/uname "$@"
STAND_IN
  chmod 755 /usr/local/bin/loginctl /usr/local/bin/uname
}

install_machine() {
  local port=$1
  export DEBIAN_FRONTEND=noninteractive
  dpkg -i "$from"/libwrap0_*.deb "$from"/openssh-sftp-server_*.deb "$from"/openssh-server_*.deb > /dev/null
  mkdir -p /opt/node /opt/guide
  tar -xJf "$from"/node-v*-linux-x64.tar.xz -C /opt/node --strip-components=1
  cp "$from"/stand-ins/*.js /opt/guide/
  printf '#!/bin/sh\nexec /opt/node/bin/node -r /opt/guide/linux-statusline.js /opt/guide/fake-claude.js "$@"\n' > /usr/local/bin/claude
  printf '#!/bin/sh\nexec /opt/node/bin/node /opt/guide/fake-codex.js "$@"\n' > /usr/local/bin/codex
  chmod 755 /usr/local/bin/claude /usr/local/bin/codex
  stand_in_for_the_system
  useradd -M -d "$home" -s /bin/bash "$user"
  # No password at all, and not a locked account: the key is the only way in.
  usermod -p '*' "$user"
  ssh-keygen -A > /dev/null
  printf '%s\n' "Port $port" 'ListenAddress 127.0.0.1' 'HostKey /etc/ssh/ssh_host_ed25519_key' \
    'PubkeyAuthentication yes' 'PasswordAuthentication no' 'KbdInteractiveAuthentication no' 'PermitRootLogin no' \
    "AllowUsers $user" 'UsePAM no' 'PidFile /run/sshd-guide.pid' 'Subsystem sftp /usr/lib/openssh/sftp-server' \
    > /etc/ssh/sshd_config.guide
  mkdir -p /run/sshd
  printf '[network]\nhostname = %s\ngenerateHosts = false\n' "$name" > /etc/wsl.conf
  hostname "$name"
  grep -q " $name\$" /etc/hosts || echo "127.0.1.1 $name" >> /etc/hosts
  local version
  version=$(/opt/node/bin/node --version)
  echo "node $version and the two stand-ins are on the machine"
}

reset_account() {
  local theme=$1
  case $theme in dark|light) ;; *) refuse "no such theme: $theme" ;; esac
  end_processes "$user"
  rm -rf -- "${home:?}"
  mkdir -p "$home/.ssh" "$home/.claude" "$home/projects/site/src"
  cp -r /etc/skel/. "$home/"
  cp "$from/key.pub" "$home/.ssh/authorized_keys"
  printf '# site\n\nThe marketing site.\n' > "$home/projects/site/README.md"
  printf 'export const routes = ["/", "/pricing", "/docs"]\n' > "$home/projects/site/src/routes.ts"
  # The machine's own Claude Code sign-in (an invented account of the sample data) and the stand-ins' stage file.
  /opt/node/bin/node -e '
    const fs = require("fs"), C = require("/opt/guide/content.js")
    const [theme, home] = process.argv.slice(1)
    const put = (file, o) => fs.writeFileSync(file, JSON.stringify(o, null, 2) + "\n")
    put(home + "/.claude.json", { hasCompletedOnboarding: true, oauthAccount: { emailAddress: C.ACCOUNTS[0].email, organizationName: "Larkspur" } })
    put(home + "/.claude/.credentials.json", { claudeAiOauth: { accessToken: "sample", refreshToken: "sample", expiresAt: Date.now() + 7 * 3600e3, scopes: ["user:inference", "user:profile"], subscriptionType: "max" } })
    put("/opt/guide/fake-stage.json", { mode: "guide", statusDir: "", home, root: home, guide: { theme, states: {} } })
  ' "$theme" "$home"
  chown -R "$user:$user" "$home"
  chmod 700 "$home" "$home/.ssh"
  chmod 600 "$home/.ssh/authorized_keys" "$home/.claude/.credentials.json"
  echo "the account $user is new, for the $theme pictures"
}

case $what in
  install) install_machine "${3:?the port}" ;;
  reset) reset_account "${3:?the theme}" ;;
  *) refuse "no such step: $what" ;;
esac
