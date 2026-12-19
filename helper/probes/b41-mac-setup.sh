#!/usr/bin/env bash
# Set-up of lane MACP41's Mac probes, on a GitHub-hosted Mac only: the system's
# own Remote Login on the loopback (the sshd a person's Mac has, started by
# launchd, not one this job starts), a second account nobody signs in to at the
# desktop, a folder with a file in each place the folder probe reads, and the
# pictures. Everything here ends with the runner.
#   bash b41-mac-setup.sh <probe folder>
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] && [ "${RUNNER_ENVIRONMENT:-}" = github-hosted ] && [ "$(uname -s)" = Darwin ] || { echo "a GitHub-hosted Mac only"; exit 2; }
B=$1; here=$(cd "$(dirname "$0")" && pwd)
me=$(whoami); u=aiccnogui
mkdir -p "$B"; chmod 755 "$B"
cp "$here"/b41-mac-*.sh "$B/"; chmod 755 "$B"/b41-mac-*.sh

mkdir -p ~/.ssh; chmod 700 ~/.ssh; chmod go-w "$HOME"
[ -e ~/.ssh/id_ed25519 ] || ssh-keygen -t ed25519 -N '' -f ~/.ssh/id_ed25519 -q
cat ~/.ssh/id_ed25519.pub >> ~/.ssh/authorized_keys; chmod 600 ~/.ssh/authorized_keys

uid=$(dscl . -list /Users UniqueID | awk 'BEGIN { m = 600 } $2 > m && $2 < 60000 { m = $2 } END { print m + 1 }')
for kv in "UniqueID $uid" 'PrimaryGroupID 20' 'UserShell /bin/zsh' 'RealName AICCprobe' "NFSHomeDirectory /Users/$u"; do sudo dscl . -create "/Users/$u" ${kv%% *} "${kv#* }"; done
sudo createhomedir -c -u "$u" >/dev/null 2>&1 || sudo mkdir -p "/Users/$u"
sudo install -d -o "$u" -g staff -m 700 "/Users/$u/.ssh"
sudo install -o "$u" -g staff -m 600 ~/.ssh/id_ed25519.pub "/Users/$u/.ssh/authorized_keys"
if dscl . -read /Groups/com.apple.access_ssh >/dev/null 2>&1; then for a in "$me" "$u"; do sudo dseditgroup -o edit -a "$a" -t user com.apple.access_ssh; done; fi
sudo dscacheutil -flushcache

# As a Mac account with Node has it, and the env file the probe writes (its model stand-in).
node_dir=$(dirname "$(command -v node)")
for a in "$me" "$u"; do
  h=/Users/$a
  [ "$(dscl . -read "$h" UserShell | awk '{print $2}')" = /bin/zsh ] || sudo dscl . -create "$h" UserShell /bin/zsh
  printf 'export PATH="%s:$PATH"\n' "$node_dir" | sudo tee -a "$h/.zprofile" >/dev/null
  echo '[ -f "$HOME/.aicc-e2e-paste-env" ] && . "$HOME/.aicc-e2e-paste-env"' | sudo tee -a "$h/.zshrc" >/dev/null
  for d in aicc-b41-plain Documents Desktop Downloads Pictures Movies; do sudo mkdir -p "$h/$d"; echo "b41 $d" | sudo tee "$h/$d/b41.txt" >/dev/null; done
  sudo chown -R "$a:staff" "$h/aicc-b41-plain" "$h/.zprofile" "$h/.zshrc"
  for d in Documents Desktop Downloads Pictures Movies; do sudo chown "$a:staff" "$h/$d" "$h/$d/b41.txt"; done
done
chmod a+rx "$HOME" 2>/dev/null || true

# A disk of its own, as an attached one is seen: /Volumes/B41DISK.
hdiutil create -quiet -size 30m -fs APFS -volname B41DISK "$RUNNER_TEMP/b41disk.dmg"
hdiutil attach -quiet "$RUNNER_TEMP/b41disk.dmg"
echo 'b41 disk' > /Volumes/B41DISK/b41.txt; chmod 777 /Volumes/B41DISK

# The pictures: a small PNG, its TIFF and its JPEG.
base64 -D > "$B/pic.png" <<'PNG'
iVBORw0KGgoAAAANSUhEUgAAABAAAAAICAYAAADwdn+XAAABNklEQVR42g3QkZYsQRBF0cLGwsbAwcTGwMbEwcDGxMbEh/UJgYOFDwMHCwfjExLHzgRsumsduNu2bexFSitaerEyyixH8XKWKFfJssq2SQXkhshOkzsqQpcPTBpDHkxRDnni0jnlkxDjkhcpgyXvCmgFdEdUaNpQVbp2TI2hg6mTQw9cnVNPQoNLL1KTpasCVgG7I9Zo9kTN6PbG7GDYF9OCw35wW5x2I0y47EFaZ9mrArMCU5CptGnonPTp2AzGTGbtR+1e+1l71H7VnrWv2rfNK+AfiHeav1F3un9jvhh+Z3p94C/cD07/T3hy+Y30xvLPCkQFoiFhtDjQCHosLIQRnRn1QZx4JGfsRChXDDKcFVcFsgL5QHLQ8gvNpOcdy87If8ysD/IXz8aZLyKdK3/I3Fn55A8xBCGQ/tbeBgAAAABJRU5ErkJggg==
PNG
sips -s format tiff "$B/pic.png" --out "$B/pic.tiff" >/dev/null
sips -s format jpeg "$B/pic.png" --out "$B/pic.jpg" >/dev/null
chmod 644 "$B"/pic.*

answers() { [ "$(ssh -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new "$1@127.0.0.1" 'echo SSHD_UP' 2>>"$RUNNER_TEMP/ssh-client.log" | tail -n 1)" = SSHD_UP ]; }
if nc -z 127.0.0.1 22; then echo "Remote Login was on already"; else
  sudo launchctl enable system/com.openssh.sshd
  sudo launchctl bootstrap system /System/Library/LaunchDaemons/ssh.plist || true
  for i in $(seq 1 40); do nc -z 127.0.0.1 22 && break; sleep 0.5; done
fi
for a in "$me" "$u"; do answers "$a" || { echo "::error::no answer over ssh for the $( [ "$a" = "$me" ] && echo desktop || echo second ) account"; cat "$RUNNER_TEMP/ssh-client.log"; exit 1; }; done
echo "Remote Login answers for both accounts; the desktop's user is $(stat -f%Su /dev/console)"
ps -axo pid=,ppid=,user=,command= | grep '[s]shd' || true
