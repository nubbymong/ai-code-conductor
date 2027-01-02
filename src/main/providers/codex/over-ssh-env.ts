/**
 * 2.1.3-beta.42 (#854, ADR-069): Codex sends what it copies to the terminal
 * (OSC 52), from where the app puts it on this computer's clipboard, where it
 * knows it is reached over the network. It reads that from SSH_TTY or
 * SSH_CONNECTION. The session helper starts it on a Linux or macOS machine with
 * neither, so it would copy to that machine's clipboard alone: the launch there
 * says it itself, as OpenSSH does, with a terminal's path, or on Windows the
 * word OpenSSH sets there. Codex looks only at whether the variable is there.
 */
export function codexOverSshEnv(windows: boolean): Record<string, string> {
  return { SSH_TTY: windows ? 'windows-pty' : '/dev/tty' }
}
