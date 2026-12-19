# The b41 Mac probes: image paste on a remote Mac, and what a machine needs

For issues #813 (image paste in a session on a remote Mac) and #814 (guiding a
user through a machine's settings). No product code. Every probe refuses to run
anywhere but on a GitHub-hosted runner: they write the general pasteboard, make
accounts, change the sleep timer and take privacy grants away.

`b41-mac-paste-ci.yml` is the workflow. It is kept here, where nothing runs it;
to run it, copy it to `.github/workflows/` on a branch named
`probe/b41-mac-paste` and push. It holds every job; the runs below each ran a
part of it.

| File | What it answers |
|---|---|
| `b41-mac-setup.sh` | The system's own Remote Login on the loopback, a second account nobody signs in to at the desktop, the files the others read |
| `b41-mac-pasteboard.rs` | The writer and reader: NSPasteboard through the Objective-C runtime, no crate, AppKit loaded when it is needed; `sense` times each cheap reading of "is there a desktop login" |
| `b41-mac-context.sh` | Every write and read back, by `osascript` and NSPasteboard, for one process context |
| `b41-mac-agent.sh` | Runs commands from a shell inside a session holder's terminal, with or without an ssh connection. The holder process itself starts nothing here |
| `b41-mac-paste.live.ts` | The live probe, on the app's own remote classes: a live ssh session, a holder with its link, with none and attached again; then real Claude Code 2.1.332 and 2.1.351 and Codex 0.157.1 through the app's own paste route, the picture checked at probe P11's model stand-in |
| `b41-mac-more.sh` | Large pictures, the stored file taken away, a clear that takes only our own picture, a kept process that holds the Mac awake |
| `b41-mac-privacy.sh`, `b41-mac-reads.c`, `b41-mac-folders.sh` | Folder privacy with a control, sleep, the pasteboard service coming and going under an older process (`b41-mac-old.sh`), a locked screen (`b41-mac-kept-tty.sh` is its kept terminal: a detached `script` running perl, not a session of the helper) |
| `b41-windows-setup-reads.mjs`, `b41-linux-setup-reads.sh` | Which settings of a Windows or Linux host read over ssh without a prompt, as a plain account and as an administrator |

Runs, 19 Dec 2026: 50454785397 (macOS 26.7.3 arm64), 50455555484 (macOS 27.0.1
arm64, macOS 15.8.3 Intel, and the privacy probe on macOS 26), 50456326027 (the
writer as it would be built, the Windows and Linux reads), 50457729087 (large
pictures, `B41_ROUNDS` with a size after each way; an attached tab and sleep).
Run 50456939227 is the same as the last one and ended red on the probe's own
check, not on a paste: it looked for a picture no CLI had sent before, and both
Claude Code versions make the same smaller picture of a large one. The probe now
counts each tab's own pictures.

What a hosted Mac cannot show: its system integrity protection is off, and the
control in `b41-mac-privacy.sh` is refused no folder there, so nothing here says
what an ssh session is refused on a person's Mac. Nobody signs out of the
desktop either: the runner's own agent lives in that login.

Not shown by these probes either:

- The writer started by the `hold` process itself, with no terminal, as a
  product would do it. Every writer here was started by a shell inside the
  holder's terminal.
- Snap. Only the paste key's route ran; Snap shares its turn and its send
  (`src/main/paste/helper-route.ts`).
- macOS's own question before a program reads the pasteboard (documented by
  Apple from macOS 15.4). No probe reads `NSPasteboard.accessBehavior`, and no
  log shows a question.
- Whether a Windows firewall rule for OpenSSH is on, or for which networks, as a
  plain account: `netsh` is read only for the rule's name.
- The service file that gives an account with no desktop login a pasteboard
  (`b41-mac-privacy.sh` loads it and takes it away) at a later desktop sign-in.

Times, read from the logs: a small picture reached its tab in 1.1 to 4.0 s (the
slowest, Codex on the Intel Mac); the look-up of the pasteboard service usually
took under 1 ms, once 3.6 ms.
