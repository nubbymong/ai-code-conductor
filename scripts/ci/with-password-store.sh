#!/usr/bin/env bash
# Runs a command with a password store made for this run: on macOS a keychain of
# its own, the default one while the command runs; on Linux a GNOME keyring in a
# D-Bus session of its own. It changes this user's default keychain, so it runs
# on GitHub's runners only.
set -euo pipefail
if [ "${CI:-}" != true ] || [ -z "${RUNNER_TEMP:-}" ]; then
  echo 'with-password-store: GitHub runners only' >&2
  exit 2
fi
password=$(openssl rand -hex 24)
case "$(uname -s)" in
  Darwin)
    keychain="$RUNNER_TEMP/made-for-the-run.keychain-db"
    default=$(security default-keychain -d user | sed 's/^ *"//; s/"$//')
    listed=()
    while IFS= read -r line; do listed+=("$line"); done < <(security list-keychains -d user | sed 's/^ *"//; s/"$//')
    security create-keychain -p "$password" "$keychain"
    restore() {
      security default-keychain -d user -s "$default"
      security list-keychains -d user -s "${listed[@]}"
      security delete-keychain "$keychain"
    }
    trap restore EXIT
    security set-keychain-settings "$keychain"
    security unlock-keychain -p "$password" "$keychain"
    security list-keychains -d user -s "$keychain" "${listed[@]}"
    security default-keychain -d user -s "$keychain"
    "$@"
    ;;
  Linux)
    sudo apt-get update -q
    sudo apt-get install -y -q gnome-keyring dbus-x11 libsecret-tools
    export XDG_RUNTIME_DIR="$RUNNER_TEMP/password-store-run"
    mkdir -p -m 700 "$XDG_RUNTIME_DIR"
    printf '%s' "$password" | dbus-run-session -- sh -c 'eval "$(gnome-keyring-daemon --unlock --components=secrets)"; eval "$(gnome-keyring-daemon --start --components=secrets)"; export GNOME_KEYRING_CONTROL; exec "$@"' sh "$@"
    ;;
  *)
    echo 'with-password-store: macOS and Linux only' >&2
    exit 2
    ;;
esac
