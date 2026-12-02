## 2026-12-02 -- A Codex session on a machine takes pictures, and names its account

aicc_planning#481, plan 2.1.3-beta.25 phase 5, app half (ADR-032 R4), with the phase 4 leftover
(E4) and the E5 recheck MINOR. The holder half (the `wayland` capability and socket) landed
before; this is the app's side of it.

- **The launch.** A Codex launch on a Linux machine asks for the session's data-control socket
  (`RemoteLaunch.wayland`, sent as `term.launch` `wayland: true`) only when the holder's hello
  offers `wayland` and the launch's env names neither `WAYLAND_DISPLAY` nor
  `DBUS_SESSION_BUS_ADDRESS` (in any case): an older holder, or such an env, would refuse the
  launch with `bad-field`, so the launch then goes without the field and starts. The driver reads
  `term.launched.wayland`: `ok` serves the tab's paste; any other answer, or none, leaves the
  session running, and a paste says "Image paste is not available in this tab:" and why.
- **An attach to a kept session** sends no launch, so it runs the new `wlsock` fixed script: `wl
  ok` only for a 0600 socket of the user's own (no link) in the session's private folder. It
  writes nothing and connects to nothing. A session kept from before this version says it was
  started without the socket.
- **The paste route.** Unchanged for Claude Code (the stand-in). For a tab served by the socket:
  the picture by `file.put` as a PNG only (the socket offers no JPEG), then Ctrl+V on the
  holder's screen, then Codex's own composer rule (session-screen.ts, the stricter check) types the
  sentence and Enter once `[Image #N]` shows. No placeholder in 10 s: a plain note that a command
  Codex runs may be reading its clipboard there.
- **The decision on `shell_environment_policy`.** Left alone: the commands Codex runs keep both
  variables. Overriding it from the command line replaces the user's own array on that machine
  (and the app reads no Codex config there to merge it), and what it would keep from the
  commands is the session's picture, which they can read as Claude Code's commands read it
  through the stand-in. The blocked-paste case is bounded by the holder and gets the note above.
  Recorded in helper-protocol.md section 15, the threat model 3.3 and ADR-032.
- **Account label and weekly bars (E4).** `codexRemoteLaunch` gains `accountField` (the email
  claim in Codex's auth.json: the account folder's when it is under the home folder, else
  `~/.codex`'s; none for a sign-in tab) and `accountUsage` (this computer's reading of the tab's
  account, `readAccountUsage(..., { read: false })`, never a fresh read). Codex accounts here
  carry no email, so the usage source names its account (`RemoteAccountUsage.account`, the
  folder's basename) and the strip matches by that id while this computer lists it. The tab's
  start hands the provider its launch options for this.
- **Fix round 1 (review).** The label now draws: the strip and the sidebar card give a Codex
  session on a machine the chip of the registry account its record names
  (`providerAccountChip`, the machine's email as its title), or, on the machine's own sign-in,
  the email its start read there, cut in the middle. The header's account pill stays Claude
  Code's alone, as for a local Codex session. Only a current reading draws bars: `live` or
  `read`, within 90 s of now (Claude Code's bound for a running session's figure); a `last-seen`
  reading (this computer's own history, which never sees the machine's sessions) is `stale`, so
  the machine's own five-hour and weekly figures stay and the note shows. The note has Codex's
  own titles (no extra usage). The image paste known issue says only what was tried: Claude
  Code's paste on Linux x86-64, and for Codex only the helper's socket half.
- **E5 MINOR.** An archived Codex account on an SSH Persistent tab is refused as an inactive one
  is (the needs-attention line, no "no longer on this computer", no notice), through a new
  `RemoteAccounts.archived()`; archived accounts stay off the machine lists.
- **Not run here.** The live Codex case in `tests/live/remote-paste.live.ts` runs on CI only
  (ci.yml `remote-helper-e2e`, which now installs Codex 0.157.1 into its own prefix); it was
  typechecked, never run. `tests/unit/remote-helper/clip-stand-in-sh.test.ts`'s `wlsock` case is
  CI only too.
