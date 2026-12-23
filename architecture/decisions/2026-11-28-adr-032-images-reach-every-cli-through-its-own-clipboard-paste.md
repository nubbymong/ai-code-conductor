# ADR-032: Images reach every CLI through its own clipboard paste

- Status: Accepted (owner approval of the 2.1.3-beta.21 plan on the Agent
  Canvas, 2026-11-28, phase 1). The probes below
  can still reshape the slice each one gates; none can bring a file path
  back.
- Date: 2026-11-28
- Supersedes in ADR-030: D5 for images (text paste is unchanged); the delivery
  named in component row 8; the image half of D6; the Target column of the
  parity rows "Image paste" and "Snap"; the second sentence of declared
  exception 6; probe P4; the image clause of row 14; ADR-029 decision 7 as
  ADR-030 amended it (`:62-64`); declared exceptions 2 and 3 (reopened); Q7
  (answered). Amends declared exception 13 and the "Unchanged" line at `:71`.
  The Vision screenshots row (`:246`) and ADR-030's parked Q6 (`:1054`) are
  not changed. See "What this changes in ADR-030".
- Row 12 (`:90`): vision screenshots keep ADR-030's target, not row 8's paste
  route.
- Related: ADR-008 (the terminal's copy and paste keys), ADR-009 (adversarial
  review), ADR-030 (one session helper on every machine), ADR-031 (a review's
  argv)
- Amended: 2.1.3-beta.32, declared exception 13; see
  "Amendment, 2.1.3-beta.32" at the end. 2026-12-22 (2.1.3-beta.42): ADR-069
  replaces what is said here of OSC 52; see the last amendment.

## Context

At 2.1.3-beta.20 (origin/beta 49a8ddb9) every picture the app delivers goes in
as a file path:

- Alt+V with the focus outside the terminal: the renderer's bubble listener
  (`src/renderer/hooks/useKeyboardShortcuts.ts:142-215`) asks main to save the
  clipboard picture (`src/main/ipc/clipboard-handlers.ts:69-94`) as a JPEG in
  `<resources>/screenshots/`. Main then pastes the path: a bracketed paste of
  it into Claude Code (`src/main/providers/claude/run-screen.ts:129`), or into
  Codex's composer (`src/main/providers/codex/session-screen.ts:452`), and what
  Codex does not take is typed back as "sentence path"
  (`src/renderer/lib/codexComposer.ts:351-366`). What main does not take for
  Claude Code is typed as "sentence path" and Enter by the 'enter' image line
  (`src/renderer/utils/imageTransfer.ts:108-112`, `composeLocalPathPrompt`
  `:74-80`). A plain terminal or a local partner shell gets the quoted path
  typed (`src/renderer/hooks/useKeyboardShortcuts.ts:159-199`:
  `typeImagePathIntoShell` at `:178` and `:194`; `imageTransfer.ts:258-262`,
  `composeShellImagePath` `:238-240`). An SSH tab gets a prompt asking Claude Code to call
  `fetch_host_screenshot` (`src/renderer/utils/imageTransfer.ts:60-67`,
  `:176-191`).
- Snap's two items, Rectangle
  (`src/renderer/components/ScreenshotButton.tsx:74-91`) and Window (`:93-104`,
  offered at `:144-153`), send their saved file down the same routes.
- Alt+V with the terminal focused: `isPasteChord`
  (`src/renderer/utils/terminalInput.ts:164-176`) leaves Alt out, so xterm
  sends ESC v and the CLI reads the clipboard itself. Ctrl+V, Cmd+V and
  Shift+Insert belong to ADR-008's capture-phase handler
  (`src/renderer/components/terminal/terminalKeybindings.ts:55-107`), which
  pastes text only: a clipboard holding only a picture gets "nothing to paste".

The path route fails under load. In one CI job (run 46084512071, 4 CPUs) the
beta.20 Snap test C2 passed 2 of 2 with no busy process and 0 of 2 with three,
and every failure read "the composer held 106 characters of the path, as text".
Codex on Windows tells a paste from typing only by key timing (8 ms between
characters, a 60 ms idle flush; `paste_burst.rs`, rust-v0.157.1). beta.20
shipped with a known issue for it (`src/shared/app-knowledge.ts:243`).

Both CLIs already have a clipboard image paste that does not depend on timing:
one key event, after which the CLI reads the clipboard itself. Codex binds
Ctrl+V and Alt+V to `paste_image_to_temp_png` (`chatwidget/interaction.rs`
133-158). Claude Code binds `chat:imagePaste`, Alt+V on Windows and WSL and
Ctrl+V elsewhere (2.1.332).

The owner, 2026-11-28 about 01:00Z: "We should be using clipboard paste - i hate
the file path option across all options. The idea is we should be using the
helper to inject into clipboard for paste on remote machines." and "this is true
for claude as well". About 04:00Z: "this is all part of the simplification it is
all 2.1.3", which brings Codex over SSH, remote canvas files and Windows hosts
into 2.1.3.

## Decision

1. **Every picture goes in through the CLI's own clipboard image paste.** Image
   paste and Snap reach Claude Code and Codex, on this computer and on remote
   machines, as that CLI's own paste. A typed or inserted file path is not an
   acceptable end state anywhere.
2. **Who writes the clipboard: the app on this computer, the helper on a remote
   machine.**
   - On this computer, Electron main writes the picture only when the clipboard
     does not already hold what the CLI reads: for Snap, and for a copied image
     file when the CLI does not read copied files itself. When the clipboard
     already holds a picture, nothing is written.
   - On a remote machine, the helper serves the CLI's read: on Linux a
     short-lived stand-in mode the CLI runs as `xclip` or `wl-paste` (Claude
     Code), or the holder's private data-control socket (Codex, after PR2); on
     Windows and macOS hosts the holder writes that machine's clipboard. The
     picture reaches the holder first by `file.put`.
3. **The key.** The app sends the CLI's own paste key as one PTY write, never
   inside a bracketed paste, from the provider package's table below. It then
   reads the CLI's `[Image #N]` placeholder on the session's screen. For a press
   made outside the terminal, and for Snap, it then types the sentence and
   presses Enter, as today. For Alt+V pressed in the terminal it types nothing
   more: the user is writing.
4. **Which keys the app takes.** In a Claude Code or Codex session the app takes
   Alt+V wherever the focus is, in a session on this computer or a helper tab,
   except while the session's partner shell is on screen
   (`src/renderer/hooks/useKeyboardShortcuts.ts:150`): there Alt+V goes to the
   partner shell as a key, and nothing is sent to the CLI. In those sessions (not the partner view) it also takes Ctrl+V (Cmd+V on a Mac) when the clipboard holds only a
   picture. On a tab on the old SSH path a focused Alt+V stays xterm's, as
   today; only a press from outside the terminal gets the fetch request
   (decision 9), and Ctrl+V with only a picture says nothing to paste. Text
   paste is unchanged (ADR-008). In a plain
   terminal or a partner shell, Alt+V goes to the program there as a key (a CLI
   started there by hand reads the clipboard itself), and no path is typed.
5. **After Snap the picture stays on this computer's clipboard**, as a Snipping
   Tool picture does, whichever machine the session runs on. The clipboard's
   earlier content is not saved or restored around a write. The picture is an ordinary clipboard item: no
   transient markers, and Windows clipboard history and cloud sync follow the
   user's own settings.
6. **What a CLI does not take is reported, never typed.** No placeholder within
   the wait, or the CLI's own failure line, puts a note in the session's paste
   hint: the picture is on the clipboard, press Alt+V in the session. No path,
   no take-back.
7. **One owner per job (ADR-030's rows).** Row 8 (Paste and Snap) decides
   whether a press is an image paste and what must be written. Row 14 (the
   provider packages) holds each CLI's key, formats and copied-file rule per OS.
   Row 3 (the session client) sends the key through one door. Row 4 (the helper)
   holds a host's paste folder and serves or writes that host's clipboard,
   deciding nothing. Row 2 (the renderer) reports the key.
8. **`file.put` is built for remote sessions only.** It carries the picture to
   the holder's per-session paste folder. No pasted or Snapped picture goes
   through a paste folder on this computer; vision screenshots keep ADR-030's
   target (`:246`, ADR-030's Q6).
9. **Order, by milestone** (beta numbers are planned, and ADR-030 D2 re-cuts
   slices by measured pace). First (planned 2.1.3-beta.21): this computer
   (Windows, macOS and Linux app machines) and Claude Code in a helper tab on a
   Linux host. Codex on Linux hosts comes with Codex remote sessions (planned
   2.1.3-beta.24), after PR2. Image paste on macOS hosts comes with macOS hosts
   (planned 2.1.3-beta.26), after PR5; on Windows hosts, with Windows hosts
   (planned 2.1.3-beta.27), after PR4. Until its route lands, image paste into
   a remote Codex session is shown as not available yet. A tab on the old SSH
   path keeps today's tool route (a request naming the saved file for the tool, never its
   path) until the remote deletion (planned 2.1.3-beta.30).

## Each OS and each CLI

The key is what the app writes to the PTY. "Writes the clipboard" names who
puts the picture there, and when.

| Session runs on | CLI | Key the app sends | What the CLI reads | Formats written | Writes the clipboard |
|---|---|---|---|---|---|
| This computer, Windows | Claude Code | ESC v (`1B 76`, Alt+V), unless the account's keybindings file rebinds `chat:imagePaste` | `powershell -NoProfile -NonInteractive -Sta`, WinForms `Clipboard.GetImage()`, saved as PNG; a copied file list is not read | CF_DIB and the registered `PNG` format | The app (Electron main), for Snap and for a copied image file |
| This computer, Windows | Codex | ESC v (proven by P3.15, c11fb360) | arboard 3.6.1: a copied file list first, then `PNG`, then CF_DIBV5 (synthesised from CF_DIB) | CF_DIB and `PNG` | The app, for Snap only; Codex reads a copied file itself |
| This computer, macOS | Claude Code | Ctrl+V (`16`) | `osascript`: the clipboard as `«class PNGf»` | `public.png` and `public.tiff` | The app, for Snap and for a copied image file |
| This computer, macOS | Codex | Ctrl+V (`16`) | arboard: `NSPasteboardTypeTIFF`, and file URLs | `public.tiff` and `public.png` | The app, for Snap only |
| This computer, Linux | Claude Code | Ctrl+V (`16`) | `wl-paste --list-types` when `WAYLAND_DISPLAY` is set, else `xclip -selection clipboard -o -t TARGETS`; then the first of image/png, jpeg, jpg, webp, gif, bmp | `image/png` | The app, for Snap. A copied image file is not read on Linux (`src/main/clipboard-file.ts:138`, `:142`), as today. Without the tool its read needs (xclip under X11, as PL1 read; wl-paste under Wayland, not measured), the app sends no key and the hint names both |
| This computer, Linux | Codex | Ctrl+V (`16`) | arboard: Wayland data-control, else X11 `image/png` | `image/png` | The app, for Snap only |
| Linux host, helper tab | Claude Code | Ctrl+V (`16`), unless `keybindings.json` in the config folder that tab's Claude Code uses rebinds `chat:imagePaste` (`<configDir>` when the launch sets `CLAUDE_CONFIG_DIR`, `src/main/providers/claude/remote-launch.ts:78`, else `~/.claude`; read through a new host read beside `CLAUDE_HOST_READS`, `:93`; a `configDir` outside the home folder: Ctrl+V, as when there is no file) | `xclip` or `wl-paste` found first on `PATH`: the helper's stand-in, reached through a two-line fixed sh script under each name in the session's `bin/` folder that execs the helper by absolute path with `--store` and `--session` | The picture's own type (`image/png` or `image/jpeg`), from the session's `paste/` folder | The helper, from `file.put`'s file; no host clipboard is touched (2.1.3-beta.21) |
| Linux host, helper tab | Codex | Ctrl+V (`16`) | arboard, Wayland first: `WAYLAND_DISPLAY` names the holder's private data-control socket in the session folder (R4) | `image/png` | The holder, from `file.put`'s file; no host clipboard is touched. R4's helper half is built in 2.1.3-beta.25 after PR2 passed on the Rocky leg (capability `wayland`, the launch field `wayland`, `helper/src/wayland.rs`; `docs/remote/helper-protocol.md` section 15), with the session bus pointed nowhere for such a launch (PR2's D-Bus record; PR2 ran Codex with the login's `XDG_RUNTIME_DIR`, while a helper tab's CLI has none, so the bus address, not a run folder, is what is set) and, for a home folder too long for a socket's address, a short link to the socket in the user's run folder; arboard 3.6.1 read a picture through it on the Rocky test host. The app's side is built in 2.1.3-beta.25 plan phase 5: the launch asks for the socket only from a holder that offers `wayland`, a non-ok answer starts the session with paste not available and says why, an attach to a kept session reads the socket with the `wlsock` fixed script, the route sends a PNG only, presses Ctrl+V on the holder's screen and types the sentence once `[Image #N]` shows there; the commands Codex runs keep both variables (no `shell_environment_policy` override: it would replace the user's own) |
| Windows host | Claude Code and Codex | ESC v | As on this computer, inside the OpenSSH logon's window station | CF_DIB and `PNG` | The holder, from a message-only window (R1; 2.1.3-beta.27, after PR4). Two conditions PR4 sets: the holder breaks away from the sshd job (CREATE_BREAKAWAY_FROM_JOB, which needs the job's BREAKAWAY_OK; measured on Win32-OpenSSH 9.5.4.1 only, so beta.27 re-checks it on the OpenSSH it supports and refuses with the reason when breakaway is not allowed), and the holder starts the CLI (its descendant, sharing its window station), because each SSH connection is its own logon with its own window station and a later connection's shell sees an empty clipboard. **As built in 2.1.3-beta.30 (2026-12-06; lane L4 part 2, step L5.6, lane L8 part 2):** the writer is a short-lived child of the holder (`__clipboard`, `helper/src/hostclip.rs`), from a message-only window, waited for at most 8 s; the holder itself still never reads the picture. It writes CF_DIB and, for a PNG, the registered `PNG` format with the file's own bytes. The key is Alt+V (ESC v) for both CLIs, sent only when the holder the tab's own connection reached offers `clipboard`; a holder that stored the picture but could not put it on the clipboard gets its own note and no key. Breakaway is read, not refused: the Check reads whether Windows lets the holder outlive the sshd job, and the machine's card says whether SSH Persistent tabs are kept there (ADR-030, "Windows hosts as built") |
| macOS host | Claude Code and Codex | Ctrl+V (`16`) | As on this computer | `public.png` and `public.tiff` | The holder (R6; 2.1.3-beta.26, after PR5) |

The Claude package reads `chat:imagePaste` from `keybindings.json` in the
config folder the session's Claude Code reads and sends that chord's bytes.
On this computer's own sign-in that is `CLAUDE_CONFIG_DIR` when set, else
`~/.claude`. For an app-managed account it is not `CLAUDE_CONFIG_DIR`, as
this ADR first said: a managed launch removes that variable and makes the
profile Claude Code's home (USERPROFILE on Windows, HOME on Linux), so Claude
Code reads `<profile home>/.claude/keybindings.json`; on macOS HOME is not
redirected, so it reads the real `~/.claude`. The IPC layer works the folder
out from the realm selector the launch applies
(`src/main/account-profiles.ts`, `profileClaudeConfigDir`), so the two cannot
drift (PK1 below). For a helper tab it reads `keybindings.json` in the config folder the
tab's Claude Code uses on the host: `<configDir>` when the launch sets
`CLAUDE_CONFIG_DIR` (`remote-launch.ts:78`), else `~/.claude`, through a new
host read beside `CLAUDE_HOST_READS` (`:93`); else Ctrl+V. A binding the app cannot express as bytes
gets the hint "press Claude Code's image paste key". The app never pins the
binding, because that would override the user's choice (PK1).

## Rejected options

- **Insert the path (ADR-030 D5).** Codex on Windows reads a pasted path as
  typing when the computer is busy (C2, above), and the owner rejected the path
  route everywhere.
- **Save the user's clipboard and restore it after a write.** A restore is a
  copy, not the original. Reading every format forces the source program's
  delayed rendering, which is slow and can block. GDI handles, owner-display and
  promised formats cannot be saved byte for byte. Restoring takes ownership from
  the source program, so live links (Office's, for example) are lost. Electron
  exposes no clipboard sequence number to guard the restore. Leaving the picture
  on the clipboard, as Snipping Tool does, removes the race altogether.
- **The holder writes this computer's clipboard (a Rust Win32 writer, about 300
  lines).** Not taken for this computer: Electron main writes it with no new
  Rust code and no new crate. It stays as the fallback if PW2 finds Electron
  44's `clipboard.write` cannot write the formats above.
- **OSC 52 or OSC 5522 through the terminal.** Neither CLI reads an image that
  way. Claude Code closed anthropics/claude-code#42712 as not planned
  (2026-04-02), and Codex uses OSC 52 only to copy out. The app's xterm has no
  OSC 52 handler, and the threat model forbids one for a remote terminal
  (`docs/remote/helper-threat-model.md:207-209`). (Replaced by ADR-069 for a
  copy out; see the last amendment.)
- **Xvfb or Xwayland on the host, with the helper as the X11 selection owner.**
  RHEL 10 and Rocky 10 ship no X.org server, and the EPEL 10 request was closed
  NOTABUG. It needs packages on every host, against the no-installs direction,
  and a `DISPLAY` makes the agent's GUI programs open on an invisible screen.
- **A private X11 server in the helper (R3, about 1,200 to 2,000 lines).** Not
  taken. It is kept only as the fallback if PR2 shows Codex cannot paste from
  the Wayland stand-in.
- **Keep the pasted path for Codex on Unix hosts until the stand-in lands
  (X2).** A bracketed paste arrives there as one event, so timing would not
  bite. Rejected by the owner's words: "i hate the file path option across all
  options".
- **Install xclip or wl-clipboard on hosts.** Against the no-installs
  direction, and neither serves anything on a host with no display.

## What this changes in ADR-030

- **D5 (images).** Superseded by decisions 1 to 6 here. The rest of D5 stands:
  text paste through the holder, chunked on whole characters; the paste folder
  capped and deleted at session end (now on hosts only); the shared screenshots
  library going away (declared exception 13 keeps it until the remote deletion);
  other file kinds and drag and drop not in 2.1.3.
- **D6.** "Image paste into plain and partner terminals" becomes: Alt+V reaches
  the program in a plain or partner terminal as a key, and no path is typed.
- **Row 8 (Paste and Snap).** "Delivery by `file.put` to the session's holder,
  then asking row 3 to insert the returned path" becomes "delivery through the
  CLI's own clipboard paste: on this computer the app writes the picture only
  when the clipboard does not already hold what the CLI reads, then asks row 3
  to send the CLI's paste key; for a remote session it sends the picture to the
  holder by `file.put`, and the holder serves the CLI's clipboard read".
- **Row 4 (helper).** Gains: serving its session's clipboard read on a host (the
  stand-in on Linux; writing the clipboard on Windows and macOS hosts). It still
  makes no decision.
- **Row 14 (provider packages).** "Whether that CLI attaches an inserted image
  path like its own paste" becomes "that CLI's image paste key per OS (read from
  the CLI's own keybindings where it has them), the image formats its clipboard
  read takes, and whether it reads a copied file itself".
- **"What this changes in ADR-029", the amended decision 7.** Image paste goes
  through the holder's clipboard stand-in or clipboard write, fed by `file.put`;
  no path is inserted.
- **Parity table.** Image paste, Target: "The CLI's own clipboard paste wherever
  the focus is: the app writes the clipboard on this computer, the helper serves
  or writes it on a remote machine; no path anywhere (ADR-032)". Snap, Target:
  "... delivered as the CLI's own clipboard paste; the picture stays on this
  computer's clipboard". Canvas rendering of project files (`:250`):
  "Unchanged (declared exception 3)" becomes "remote canvas files come in
  2.1.3-beta.28 (planned)".
- **Declared exception 6.** "If probe P11 fails for one CLI, that CLI keeps its
  own paste on This computer" is removed: every CLI uses its own paste.
- **Declared exception 13** (`:361-362`). "Helper sessions never write to it"
  becomes "Helper sessions never read it; Snap saves its picture there for
  every session until the remote deletion, for the C2 proof and the tool
  route."
- **Row 12** (`:90`). Vision screenshots keep ADR-030's target (`:246`), not
  row 8's paste route.
- **`:71`** ("Unchanged. Codex over SSH stays in the feature queue.") amended:
  Codex over SSH is in 2.1.3 (ADR-032, owner 28 Nov).
- **Probes.** P4 (a CLI on a host attaches an inserted path) is withdrawn and
  replaced by PR1. P11's result stays as a record and gates nothing.
- **Protocol change 7** (`file.put` on This computer) is not needed for paste.
- **ADR-030's Q7** (`:1058`). Answered by the owner on 2026-11-28 ("it is all
  2.1.3"): Codex on remote machines is in 2.1.3. Declared exceptions 2 and 3 are reopened; their
  builds come in their own betas.

## Consequences

- C2's failure goes away by construction: the CLI gets one key event, and no
  characters of a path are timed.
- No file path is typed into any session on any path that remains at stable.
  Alt+V of a picture already on the clipboard saves no file, except for a tab
  on the old SSH path (decision 9). Snap still
  saves its file in the shared screenshots folder, for the C2 proof and the
  tool route (declared exception 13 as amended above).
- The user's clipboard holds the Snap picture afterwards. A user who copies
  text between the write and the CLI's read gets the hint; one who copies
  another picture has that picture sent (a window of about 0.3 to a few
  seconds).
- A copied image file is replaced on the clipboard by its picture (Alt+V with
  a copied file in a Claude Code session).
- Claude Code's clipboard read on Windows spawns PowerShell, which is slow under
  load. The placeholder wait is probe PW1's worst case at 3 busy processes
  times 2, at most 10 s, fixed in code before the gate job is dispatched.
  PW1's cold run put it at the cap, 10 s (the probe table).
- Claude Code's placeholder is read from the holder's screen for a held session.
  For a session still on the old local path it is read from the session's
  terminal view, as canvas markers are today. That read goes with the local
  deletion (2.1.3-beta.25).
- The app depends on each CLI's paste key, and on Claude Code shelling out to
  `xclip` and `wl-paste` by name. The provider packages own those facts.
  remote-helper-e2e (a dispatch, `ci.yml:1604`) checks the stand-in read
  against Claude Code 2.1.332, installed into that job by this change. The
  Helper job (`ci.yml:1805`) runs the stand-in's Rust tests on every helper
  change.
- On a host, any process of the session's user can read the current picture by
  running `xclip` in that session, as the agent can on a desktop. The picture
  stays in the session folder until the next picture or the session's end.
- Code deleted once nothing uses it: the bracketed path paste of both CLIs,
  Codex's Ctrl+U take-back, the typed "sentence path" lines of both CLIs
  (Codex's composer line and Claude Code's 'enter' line), and the plain
  terminal's typed path. They stayed for one beta (2.1.3-beta.21) behind a
  test switch that only an unpackaged run read, so the proof could run both
  routes in one job, and were deleted in 2.1.3-beta.22,
  with the switch, the `clipboard:saveImage` channel,
  `pty:submitPrompt`'s image path and the gate job's path-route group. The
  old SSH path's tool route (decision 9) and vision screenshots' target
  (decision 8) are not part of that deletion.

## Probes and their fallbacks

Each runs before the build it gates, except PW3 and PK1: they need an
installed build on the Windows test VM, so they run with its smoke after
publish. They first ran with the installed 2.1.3-beta.22's smoke there, on
30 Nov 2026. PR3, planned for phase 5 on the Raspberry Pi test host, did not
run before its build either, and neither did the other Pi lines (PV1 and
PV2). Those had not run as of the 2.1.3-beta.22 cut (29 Nov 2026) and still
run on the Raspberry Pi test host with the arm64 review line. This beta ships image paste into a
helper tab on arm64 untried, as its known issue says. The decision lines are
fixed before measuring and written into each probe's header. The Result
column says what each run found, read from that run's own readings (the CI
run's artifact, or the readings saved from the host), as at the 2.1.3-beta.21
cut on 29 Nov 2026; PW3's and PK1's as at the 2.1.3-beta.22 smoke on the
Windows test VM, 30 Nov 2026; PR2's, PR3's and PR5's as at the 2.1.3-beta.25
probe pack, 1 Dec 2026 (plan phase 1).

| Probe | Question | Gates | Runs | Result | If it fails |
|---|---|---|---|---|---|
| PW1 | On the GitHub Windows runner, with Codex 0.157.1 under the bundled ConPTY and Claude Code 2.1.332 against P11's model stand-in: after Electron writes the picture, do ESC v and Ctrl+V give `[Image #N]` and a turn carrying the same picture (by decoded pixels), and how long does the placeholder take, at 0 to 3 busy processes? | The local route on Windows, and the placeholder waits | Phase 2, on the GitHub Windows runner (4 CPUs), 28 Nov 2026: probe runs 46128029706 (the app on a fresh, empty PowerShell module cache) and 46128921672 (a warm cache) | Codex 0.157.1 showed `[Image #N]` 31 to 120 ms after ESC v or Ctrl+V at 0 to 3 busy processes, in both runs. Claude Code 2.1.332 on the warm cache showed it 914 to 1250 ms after ESC v. On the cold cache it showed none within the 15 s bound for ESC v at any of the 4 grades (the one placeholder seen came 13.7 s into a Ctrl+V row, most likely the ESC v read before it ending late). It ignores Ctrl+V on Windows. Every placeholder seen came with a turn carrying the picture by its decoded pixels. The cold run's worst case is over 15 s, so the wait is the cap, 10 s (`CLIPBOARD_PLACEHOLDER_WAIT_MS`, `src/main/session-input/index.ts`). The load gate then ran with that wait (run 46199316931, at b8d7d593, no retry): every clipboard-route press at 0 to 3 busy processes reached its CLI as its picture, C2 (Codex) 8 of 8 and C4 (Claude Code Snap) 8 of 8. That run is red on its path-route control only: press 3, at 2 busy processes, reached Codex as text and Codex did not come back to rest, so presses 4 to 8 were not read | The waits are the measured worst case at 3 busy processes times 2, at most 10 s. A CLI still red at 3 busy processes is diagnosed and the owner is told before the beta is cut; the path does not come back |
| PW2 | Does one Electron 44 `clipboard.write()` call with one item holding `image/png` (the W3C-shaped API whose read the app already uses, `src/main/clipboard-image.ts:10-11`) put CF_DIB and the registered `PNG` format on the Windows clipboard together, and do both CLIs read the result? | The local writer on Windows | Phase 2, on the GitHub Windows runner, 28 Nov 2026: runs 46126339163, 46127035163, 46128029706 and 46128921672 | One write left the registered `PNG` format, CF_DIBV5, CF_BITMAP and CF_DIB together, in all four runs, and WinForms `Clipboard.GetImage()` read the 320 by 200 picture. Both CLIs read it in PW1. The writer stays as built (`src/main/paste/clipboard-writer.ts`); no fallback was needed | CF_DIB alone (both readers take it); if Electron cannot write a picture at all, a short-lived helper mode writes it (the rejected Rust writer, taken as the fallback) |
| PW3 | A PNG copied in File Explorer, then Alt+V: does Codex attach it and Claude Code not? | Whether a copied file is written as a picture for Claude Code | The installed 2.1.3-beta.22 on the Windows test VM, with its smoke, 30 Nov 2026 | Passed, as decided. A copy in File Explorer puts the copied file list (CF_HDROP) and no bitmap on the clipboard. Codex attaches the file itself, and the clipboard is left unchanged. Claude Code does not read the file, so the app writes its picture (`PNG` and CF_DIB) for it, and `[Image #N]` arrives | If Claude Code reads the file itself, nothing is written for it either |
| PK1 | On the VM, in a test account with `chat:imagePaste` rebound in its keybindings file: does the Claude package read the binding and send the right bytes? | The Claude Code key on every OS | The installed 2.1.3-beta.22 on the Windows test VM, with its smoke, 30 Nov 2026 (Claude Code 2.1.332, a test account the app manages) | Failed on 2.1.3-beta.22: the wrong folder. With `alt+v` taken away and `alt+q` bound to `chat:imagePaste` in `<profile home>\.claude\keybindings.json`, the app's Alt+V sent ESC v (now unbound), nothing attached, the paste answered `no-placeholder`, and the hint said to press Alt+V. ESC q written straight to the terminal attached in about 1 s, so Claude Code honours that file. With the same file also at `<profile home>\keybindings.json`, the app's Alt+V sent ESC q and the picture attached in 1027 ms, so the parse and the chord-to-bytes table are right and only the folder was wrong: the app read the profile home, where Claude Code reads no keybindings file. Claude Code 2.1.332 also reloads the file in a running tab. The fix reads `<profile home>/.claude` on Windows and Linux and the real `~/.claude` on macOS, from the realm selector the launch applies; PK1 runs again on the VM with the fix | A binding it cannot read or express gets the hint to press Claude Code's own key |
| PM1 | On the GitHub macOS runner: after the app's write, does `osascript -e 'clipboard info'` list PNGf and TIFF, and do both CLIs attach with Ctrl+V? | The macOS writer | Phase 3, on the GitHub macOS runner, 28 Nov 2026: probe run 46139776011 (at b33fd288), then readings run 46150297567 (at 331c77c3) | After the app's write, `clipboard info` listed «class PNGf» and TIFF picture (with the system's own translations beside them), and Ctrl+V gave `[Image #N]` in 345 ms (Claude Code) and 213 ms (Codex), each turn carrying the picture by its pixels. The W3C write alone, and with the TIFF added, read the same. The writer stays as built. In the readings run both CLIs took the app's route each way it is offered (Option+V in and out of the terminal, Cmd+V with only a picture, a copied PNG file), 68 to 826 ms to the placeholder, every turn carrying the picture. Not measured: the privacy prompt (Paste from Other Apps), which is 2.1.3-beta.23's | TIFF added by `osascript` with `sips`; the privacy prompt (Paste from Other Apps) is checked on a real Mac in 2.1.3-beta.23 |
| PM2 | On macOS today, do Ctrl+V and Option+V with the terminal focused give Claude Code and Codex a picture? | Confirms the suspected dead Claude Code paste there | Phase 3, on the GitHub macOS runner, 28 Nov 2026: probe run 46139776011 | Recorded: beta.20's focused Option+V typed the square root sign into both CLIs' composers, and no new placeholder showed, which confirms the suspected dead paste. Ctrl+V was not sent: beta.20 sent no byte for a focused Ctrl+V or Cmd+V with no text (read from its code at 49a8ddb9, not measured). The new route replaces both: on a Mac the app matches Option+V by its key code (`src/renderer/utils/shortcuts.ts`) | Recorded either way; the new route replaces it |
| PL1 | On the GitHub Ubuntu runner under X11: after the app writes `image/png`, do Claude Code (with xclip, with wl-paste, with neither) and Codex attach? | The Linux writer | Phase 3, on the GitHub Ubuntu runner under Xvfb (X11), 28 Nov 2026: probe run 46139776011, then readings run 46150297567 | Codex attached with xclip, with wl-paste alone and with neither (53 to 55 ms). Claude Code attached only with xclip (58 to 59 ms; `xclip -o -t TARGETS` listed image/png), not with wl-paste alone or with neither. The raw `image/png` write read the same. So under X11 Claude Code needs xclip: without the program its read needs, the app sends no key and the hint names both (`src/main/providers/claude/linux-clipboard-tools.ts`), and no CLI is shown not available. In the readings run Codex took Alt+V in and out of the terminal and Ctrl+V with only a picture, with neither program and with xclip, and Claude Code the same with xclip (55 to 472 ms); with neither, and with wl-paste alone, Claude Code got the hint and no key. Not measured: Wayland desktops | If a CLI does not attach under X11, Snap on Linux app machines says 'Snap into a session is not available on this computer in this beta', with no path; `app-knowledge.ts` gets a known issue, and the owner is told. Alt+V with a picture already there is unaffected. Wayland is not measured in CI and is recorded as not measured; Linux Snap stays experimental (declared exception 7) |
| PH1 | Does `file.put` store a picture in the holder's `paste/` folder with its hash, refuse over the caps, remove a partial file on a timeout and remove the folder at session end? | Every remote route | Phase 4, then in CI on every run that touches the helper: the Helper job's `helper/tests/paste.rs` on macOS, Windows, Linux x86-64 and Linux arm64 (read in run 46157349203, at 84a3e8a1, 28 Nov 2026; the Helper jobs were green again at the aggregate head 73840513, run 46208532221), and the remote-helper-e2e line in `tests/live/remote-helper-device.live.ts`, on the GitHub Ubuntu runner over ssh to its own sshd (last in run 46206289022, at df9ccf5f, 29 Nov 2026) | Passed: 6 of 6 tests on each of the four Helper jobs, and the live line: a picture stored and read back on the host by its hash (folder 0700, file 0600), the one before it replaced, the caps and refused names answered before a byte, a bad hash and a stalled upload (30 s in the build the installers carry) leaving nothing, and the folder gone after the session's end | It is fixed until it does; no remote route ships without it |
| PR1 | On Rocky Linux 10 (x86-64, read-only check first: `dnf list --available xclip wl-clipboard xorg-x11-server-Xvfb xwayland-run`), in a held Claude Code session with a throwaway `xclip` script first on `PATH` after the login shell's rc files: does Claude Code show `[Image #1]` and carry the picture? | The Claude Code stand-in on Linux hosts | Phase 5, on the Rocky test host (Rocky Linux 10.2, x86-64), 28 Nov 2026, 11:34Z to 11:37Z | Passed, 3 runs of 3. `dnf list --available` (read-only): xclip and wl-clipboard (EPEL) and xwayland-run (AppStream) are available, and xorg-x11-server-Xvfb is not; nothing was installed. Claude Code 2.1.332, started as `remoteLaunchSpec` starts it, with a throwaway `xclip` script first on `PATH` after the rc files: Ctrl+V showed `[Image #1]`, and the turn carried the picture byte for byte (a 168-byte, 64 by 64 PNG), in two runs. Claude Code ran the script by `PATH` with no shell between: `xclip -selection clipboard -o -t TARGETS`, then `xclip -selection clipboard -o -t image/png`. The fallback was read too, in a third run: with `WAYLAND_DISPLAY` naming a path with no socket and only a throwaway `wl-paste` first on `PATH`, it ran `wl-paste --list-types`, then `wl-paste --type image/png`, and passed the same way. The model was a loopback stand-in that names the colour of the picture the turn carries, not a real model | If Claude Code does not consult the stand-in, `WAYLAND_DISPLAY` is set to a session-folder path so it asks `wl-paste` first; if neither, image paste into a Claude Code helper tab shows as not available yet, as for a remote Codex session (decision 9), and the owner is told |
| PR3 | On the Raspberry Pi 5 (arm64): what are `XDG_SESSION_TYPE` and `/run/user/<uid>/wayland-*`, and does the session's stand-in leave a desktop session untouched? | The same, on a host with a desktop | Not run yet: it runs on the Raspberry Pi test host with the arm64 review line (PV1 and PV2 there, `helper/probes/README.md`); the Pi lines had not run as of the 2.1.3-beta.22 cut (29 Nov 2026), and did not run in the 2.1.3-beta.25 probe pack (1 Dec 2026): the Raspberry Pi arm64 test login did not accept the Windows 11 test VM's key. Its script, `helper/probes/b25-PR3-pi-desktop-stand-in.py`, is committed with its decision line before it runs: the helper's clip mode behind the two scripts the app writes, sent only the four read shapes Claude Code sends, with the desktop sessions, display sockets and the login shell's lookup compared before and after | Not run yet; owed. It needs only the key step (the Pi's admin adds the Windows 11 test VM's key to the test login on the owner's word) and the linux-arm64 helper of the 2.1.3-beta.24 installer in the probe's own folder: no Claude Code, no Codex, no sign-in | Recorded; the stand-in is per session and on `PATH` only, so a desktop does not change it |
| PR4 | On the Windows test VM over OpenSSH: in one connection, does a process with a message-only window write CF_DIB and PNG, does a child `powershell -Sta` read it with `GetImage()`, is the console user's clipboard unchanged, and does a holder started in one connection still serve its CLI after a disconnect? | Windows hosts (R1) | Recorded in beta.21 (cheap), on the Windows test VM over Win32-OpenSSH 9.5.4.1, from 23:59Z on 28 Nov to 00:04Z on 29 Nov 2026; the build is 2.1.3-beta.27 | Recorded; it gates beta.27's build, not this beta. The write: yes, a message-only window in the SSH logon (session 0, its own window station `Service-0x0-<luid>$`) writes CF_DIB and `PNG` of a known 64 by 48 picture. The read: yes, a child `powershell -Sta` reads the exact pixels with `GetImage()`. The console clipboard: unchanged; the console session's `WinSta0` clipboard, read in session 1 by a one-shot interactive task before and after, stayed at sequence 0 with no formats. The limit of that check: the console clipboard was empty throughout, and the reader's positive control ran in the SSH window station only. After a disconnect: no with a plain start (`Start-Process`), since the sshd job has KILL_ON_JOB_CLOSE and the holder dies at the disconnect; yes with CREATE_BREAKAWAY_FROM_JOB, which the job's BREAKAWAY_OK allows: the holder survives, and a reader it starts after the disconnect gets the picture. A reader started by a new connection's shell sees an empty clipboard, because each SSH connection is its own logon with its own window station | Windows hosts show image paste as not available yet, and the owner is told before Windows hosts become a default |
| PR2 | On Ubuntu in CI, then on Rocky and the Pi with only the helper binary: does arboard 3.6.1 in Codex 0.157.1 start on a private data-control socket with no `wl_compositor`, and does Ctrl+V attach the picture? | Codex on Linux hosts (R4) | The 2.1.3-beta.25 probe pack, 1 Dec 2026 (it gates that beta's phase 5): the Rocky Linux 10 x86-64 test host (10.2), Codex 0.157.1, with a stand-in for the holder's socket and a loopback model stand-in (`helper/probes/b25-PR2-codex-data-control.py`), run again twice after two fixes to its clean-up, each its own commit. The Raspberry Pi leg is owed (its test login did not accept the Windows 11 test VM's key); the Ubuntu CI leg did not run in this pack | Passed on the Rocky leg, 3 runs of 3. With `WAYLAND_DISPLAY` naming a socket that offers `wl_seat` and both data-control managers (`ext_data_control_manager_v1` and `zwlr_data_control_manager_v1`) and no `wl_compositor`, no `DISPLAY` and no clipboard program on `PATH`, Ctrl+V showed `[Image #1]` 50 ms after the key, and the turn that followed carried the socket's picture (a 64 by 48 PNG) with the same decoded pixels. Codex bound `wl_seat` v2 and `ext_data_control_manager_v1` v1 when both were offered, opened three short connections per paste (two set-up checks, then one receive of `image/png`) and never wrote the clipboard; a socket offering only the zwlr manager (bound at v1 and v2) or only the ext one attached the same way. The control, with no `WAYLAND_DISPLAY`, did not attach ("X11 server connection timed out"). Recorded: Codex's start with the user's `XDG_RUNTIME_DIR` (kept, as a helper tab's CLI has it) activated that desktop-installed host's user D-Bus services (portals, PipeWire, at-spi) and left one (xdg-desktop-portal-gtk) failed; after the first run they were stopped by hand, and the probe now stops them and clears the failed state itself. Its third run passed the same way (3 of 3, 50 ms) and left the host as found | The private X11 server (R3); if that fails too, image paste into a remote Codex session stays not available and the owner is told |
| PR5 | On a Mac over SSH, with and without a desktop login: can `osascript` and NSPasteboard read and write the pasteboard, and does a prompt show on the Mac's screen? | macOS hosts (R6) | The 2.1.3-beta.25 probe pack, 1 Dec 2026: the macOS 27 test VM (27.2.1, arm64) over SSH (`helper/probes/b25-PR5-macos-pasteboard.sh`); the screen itself is owed to the owner at the Mac (plan n3) | Failed on the logged-out half. With the test user signed in at the desktop: `osascript` (the clipboard as `«class PNGf»`) and NSPasteboard (`public.png`) each wrote a PNG that both read back byte for byte from the SSH session, and the desktop session read the same pasteboard (the same change count); the unified log shows no pasteboard prompt requested, only Input Monitoring preflight checks for `osascript`, answered without a prompt. Logged out (the VM's auto-login turned off for that half, then restored): `osascript`'s write returned with nothing stored and its read failed (error -4960), and NSPasteboard had no general pasteboard. So a macOS host serves image paste only while its user is signed in at the desktop | Image paste on a macOS host needs a desktop login and a one-time prompt accepted at the Mac, or shows as not available yet |

The macOS prompt list as far as SSH sees it (1 Dec 2026, the macOS 27 test VM, `helper/probes/b25-449-macos-prompt-list.sh`): the session helper from the 2.1.3-beta.24 DMG, Claude Code 2.1.332 (its own installer) and Codex 0.157.1 (its release archive) arrived over SSH with no quarantine flag, so Gatekeeper does not ask at their first run; each is signed with its maker's Developer ID (the helper with the app's), and Gatekeeper scanned the helper at each first run (not a bundle) without a prompt. No privacy or Gatekeeper prompt decision in the log names any of them; `osascript` run from SSH drew Input Monitoring preflight checks, answered without a prompt. The prompts themselves show on the Mac's screen and are owed to the owner there (plan n3): for each of the three, any dialog at first run started from a helper tab and at first image paste, and whether a pasteboard-privacy or Gatekeeper dialog appears. The Pi lines (PR2's Pi leg, PR3, and the arm64 review line PV1 and PV2) are owed: the Raspberry Pi arm64 test login did not accept the Windows 11 test VM's key, so `REMOTE_REVIEW_PROVEN` keeps no arm64 entry.

## Security notes for the pre-stable ADR-009 round

Betas skip the pass (owner rule, 2026-11-15). These are owed before stable.

- **The paste key IPC.** One new renderer-to-main channel carries "the paste key
  was pressed in session S, focused or not". It carries no clipboard content and
  no path. Main reads the clipboard itself, and Snap's capture in main keeps
  its picture, so the renderer sends no path (today it gets one back,
  `src/renderer/components/ScreenshotButton.tsx:81-83`). As built (phase 2,
  amended at its review round 1): the capture names its session and answers
  the renderer a one-shot token for the kept picture, never its path. The
  token is 16 random bytes, lives 120 s, only the last 8 are kept, and it is
  bound to the session the capture named. The renderer hands it back on the
  same channel (chord `snap`); main takes the picture by it for that session
  only, and a token presented for any other session names nothing and is used
  up. So the token is a new renderer-held capability on this channel, worth
  one paste of one picture into one session. The attack lens: a renderer that
  forges presses for a session it does not show, or replays or redirects a
  Snap token. The old image branch of `PTY_SUBMIT_PROMPT` stayed for
  2.1.3-beta.21, refused in main unless unpackaged with the switch, and was
  deleted in 2.1.3-beta.22: the channel's strict payload
  now refuses an image path outright.
- **Writing the user's clipboard.** Only on the user's own Snap, or on Alt+V
  with a copied image file. The picture stays as an ordinary item, so Windows
  clipboard history and cloud sync follow the user's own settings, as Snipping
  Tool's does. A Snap can hold secrets that were on screen: the round judges
  whether to mark Snap pictures `CanUploadToCloudClipboard = 0`.
- **The key into a PTY.** The bytes come from the provider table: ESC v or
  `16`, or the chord the account's own binding names. For a helper tab that
  binding is read from the host's file and mapped through a fixed
  chord-to-bytes table, so a host picks at most a chord from that table, never
  raw bytes. Never from a page. They are one
  raw write, never inside a bracketed paste, so a CLI cannot be made to read
  them as text.
- **A picture from this computer to a host.** New threat-model row beside
  `docs/remote/helper-threat-model.md:207-209`: on the user's key press or Snap
  only, a picture only (never text), to the one session on screen. The line at
  `:207-208` is amended to "for a remote terminal the app neither reads nor
  writes the local clipboard in answer to anything the host sends (no OSC 52);
  the user's own Alt+V or Snap is ADR-032's row". (ADR-069 replaces this line;
  see the last amendment.)
- **`file.put`.** Names from a fixed pattern (`paste-<n>.png` or `.jpg`) and
  only into `sessions/<sid>/paste/` (folder 0700, files 0600). 20 MiB each and
  100 MiB per session. The hash is checked, a partial file is removed, and the
  folder goes at session end. A host never names a local path. Threat model
  3.6 (`docs/remote/helper-threat-model.md:413-421` from 2.1.3-beta.25, at `:330-335` before this ADR) is amended: the reply
  carries the hash only and nothing is pasted.
- **The stand-in.** It is reached through a two-line fixed sh script per name
  in `sessions/<sid>/bin/` (folder 0700, each script 0700, not the 0600 of the
  other session files, `docs/remote/helper-protocol.md:47`) that execs the
  helper by absolute path with
  `--store` and `--session`, so it serves only the session that script names.
  It answers only the argv shapes Claude Code sends for a list and a read, only
  with the current picture from its own session's `paste/`, and only an image
  type. It reads no other file, and a read naming another session is refused.
  Anything else goes to the real tool by the absolute path recorded at launch,
  never through `PATH`, or exits non-zero. The `PATH` change is core's:
  `remoteLaunchSpec` (`src/main/remote-helper/session.ts:177-188`) puts
  `sessions/<sid>/bin` first on `PATH` inside the `-c` wrapper text, after the
  rc files, when the Claude package's remote launch asks for the stand-in (a
  new `RemoteLaunch` field, not an env var, since a provider's env may not set
  `PATH`, `:183-186`). For a login shell outside the sh family (no wrapper,
  `:178`), the folder is put in front of `hostAccountEnv`'s `PATH` (`:139`),
  where no rc file runs. Any process of the session's user on that host can
  read the current picture: the same user, the same trust as the session.
- **Later hosts.** The Wayland stand-in (built 2.1.3-beta.25, R4) adds a socket
  in the session folder (0600, its peers checked, one client at a time; a
  short link to it in the user's 0700 run folder when a long home folder puts
  its path out of a socket address's reach) and
  ignores clipboard sets: a client's source is cancelled at once and nothing
  is taken from it. Any process of the session's user can read the current
  picture through it, as through the `xclip` stand-in. Such a launch also has
  its session bus pointed nowhere, and the commands the CLI runs inherit
  `WAYLAND_DISPLAY` with it (threat model 3.3). The Windows host write
  (2.1.3-beta.27) must not reach the console user's clipboard: PR4 found the
  console session's clipboard unchanged by it (its limit: that clipboard was
  empty throughout, and the reader's positive control ran in the SSH window
  station only). PR4 also sets two conditions for that build. The holder must
  break away from the sshd job (CREATE_BREAKAWAY_FROM_JOB, which needs the
  job's BREAKAWAY_OK), since a holder left in it dies at the disconnect
  (KILL_ON_JOB_CLOSE); breakaway was measured on Win32-OpenSSH 9.5.4.1 only,
  so beta.27 re-checks it on the OpenSSH it supports and refuses with the
  reason when breakaway is not allowed. And the CLI must be started by the
  holder (its descendant, sharing its window station), because each SSH
  connection is its own logon with its own window station and a later
  connection's shell sees an empty clipboard. The macOS host write
  (2.1.3-beta.26) overwrites the remote user's pasteboard when a desktop login
  exists, and can raise a prompt where nobody sees it.

## Amendment, 2.1.3-beta.32: declared exception 13

Lane L2 (plan v3.3, decisions D17 to D22); recorded by lane
L10. Owner approval: the 2.1.3-beta.32 scope and the build, "Dont worry just
get on with it i trust your judgement", 2026-12-08.

- **Declared exception 13** (ADR-030 `:438-439`, as amended above at
  `:243-246`) becomes: "Snap and vision keep no picture on disk. The only
  files are (a) the old SSH path's fetch file, marked `-temp`, listed,
  deleted 60 s after its first fetch or 10 min after writing, removed when
  the app quits, and swept at start, 10 minutes after start and hourly;
  (b) `vision_screenshot` `saveTo`, an explicit write into the bound local
  session's own folders or temp, never over an existing file; (c) the
  unpackaged CI switch `CCC_E2E_SNAP_FILE=1`."
- **Consequences** (`:264-266`). "Snap still saves its file in the shared
  screenshots folder, for the C2 proof and the tool route" no longer holds:
  a Snap keeps its picture in memory under a random key, and the one-shot
  paste token names that key. The Snap e2e test in CI uses (c).
- **What this changes in ADR-030, D5** (`:211-215`). The shared screenshots
  library is gone: nothing the app writes there is kept. Pictures an earlier
  build kept carry no mark and are never swept; Settings shows their count
  and size, with Clear, while the folder holds any.

## Amendment, 2.1.3-beta.42: the macOS host row is built (stage 1, the helper)

Lane MACP41 (issue #813), stage 1: the helper only. The app does not change in
this stage; the stages after it move the app, and then Windows and Linux,
behind the same request. Owner direction, 19 Dec 2026: image paste into a tab
on any added machine must work, one request, one path, no new choice by system
in the app.

- **The macOS host row (R6) is built.** A Mac holder now offers the capability
  `picture` (helper 0.5.0) in the place Windows offers `clipboard` and Linux
  `wayland`: one list of capabilities for every system, the system's own at
  index 10. `file.stored` there means the picture is on that Mac's pasteboard
  as `public.png` or `public.jpeg` (the picture's own type, the bytes as they
  came; the TIFF flavour of the row above is not written). The row's "Formats
  written" and "Writes the clipboard" columns read: `public.png` or
  `public.jpeg`; the holder, through a short-lived mode of its own program
  that loads AppKit at run time (helper protocol section 15, "The session's
  picture"). Windows and Linux hosts keep what the rows above say until their
  stage.
- **Decision 5** ("after Snap the picture stays on this computer's clipboard")
  is amended for a Mac host: the holder clears the pasteboard for this computer
  only (`prepareForNewContentsWithOptions:` 1), so the picture is not handed
  to the person's other Apple devices through the shared pasteboard. It stays
  there until the next copy, as on Windows.
- **The picture has no name on a Mac host.** The partial file's name is removed
  before the first byte arrives, so the upload lives only in an open file and
  `paste/` stays empty whatever the end (stored, refused, failed, cut, killed).
  This is what the claim of the existing tests becomes on a Mac: "stored, and
  the folder is empty". The 100 MiB total, the mode and the read-back claims of
  Linux and Windows hosts are unchanged.
- **One picture at a time per account.** A Mac's pasteboard is the account's,
  not the session's: the holder keeps a turn (an exclusive non-waiting lock on
  its own run folder, or on `picture.lock` in it when the system refuses a lock
  on a folder), for 30 s after `file.stored` unless the app's `file.done` ends
  it. A second session gets `busy` at `file.put`, before a byte.
- **Security note, replaced.** "The macOS host write ... can raise a prompt
  where nobody sees it": the write needs no permission and raises none; the
  assistant's later read may ask, which is the machine-setup guidance of a
  later stage. A Mac with nobody signed in at its desktop has no pasteboard
  service: the holder looks the service up before it takes a byte and answers
  `signed-out`. The writer takes a type word and its input, never a path;
  loads system libraries by their full paths with a cleared environment; checks
  size and first bytes itself. Another program of the same account can hold
  the lock and block image paste; it could already do far more than that, and
  the turn ends by itself after 30 s. An assistant that does not read its
  terminal for 15 to 30 s (the key may go up to 15 s after `file.stored`, and
  the turn ends 30 s after it), and then takes the key, may read another
  picture.
- **Nobody signed in at the Mac's desktop: the ruling.** The helper does not
  load the pasteboard service to make a clipboard where there is none. The tab
  says "Nobody signed in there", and a later stage of the machine-setup
  guidance says where to sign in. This is PR5's logged-out half (the row
  above) measured again on hosted Macs with a second account that has no
  desktop: macOS 26 arm64 (run 50454785397), macOS 27 arm64 and macOS 15
  Intel (run 50455555484), the look-up's timing and the writer as it is built
  (run 50456326027). `NSPasteboard`'s general pasteboard is nil, `osascript`
  writes nothing and exits 0, the look-up of `com.apple.pasteboard.1` answers
  1102 (0 with a desktop, usually in under 1 ms), and the system's own agent
  file is refused for the account ("Bootstrap failed: 5"). A copy of that file
  edited to run in the background session loaded without root and gave a
  working clipboard until it was taken away, on all three systems, each with
  system integrity protection off. It is not used, for five reasons: it runs
  an altered copy of one of Apple's own service files on somebody else's
  machine, which no Apple page offers; it belongs to the account, not to the
  session, so a killed holder leaves it running until a restart; what happens
  when the person then signs in at the desktop was not shown, and the worst
  case is their own copy and paste going to the wrong service; every reading
  had system integrity protection off, and an ordinary Mac may refuse it; and
  the need is small (a Mac that restarts by itself can have "Automatically log
  in as" turned on, not with FileVault and not when the account logs in with
  its Apple Account password; until then the picture can be copied to that
  Mac and its path typed, as the known issue says). The whole choice is one
  function in `helper/src/picture.rs`, so looking again is cheap.
- **The stand-in section** (the holder writes the scripts, not the app) is
  unchanged until its own stage.

## Amendment, 2.1.3-beta.42: the Windows host row moves behind `picture` (stage 4, Windows)

Lane MACP41 (issue #813), stage 4: Windows only; Linux keeps what it does until its stages. The app's Windows branch is
deleted: a tab is served by what its holder offers.

- **A Windows holder offers `picture`** (helper 0.5.0) at index 10 of the one list, where it offered `clipboard` from
  2.1.3-beta.30 to beta.41, and offers `clipboard` no more. `file.stored` there means the picture is on the clipboard of
  the holder's own window station (R1 and PR4 unchanged: each SSH connection has its own window station, so it is never
  the console user's clipboard), as `CF_DIB` and, for a PNG, the registered `PNG` format. The row's "Formats written"
  and "Writes the clipboard" columns are unchanged; the writer is the same hidden mode (`__clipboard <name>`,
  `helper/src/hostclip.rs`), which still opens the file once, share-read, and decodes it with Windows' own GDI+.
- **Decision 5** is unchanged on Windows: the picture stays on the clipboard until something else is copied there.
- **The stored file is removed once its writer has ended.** What the holder keeps on the disk of a Windows host is
  one thing and for a short time: the picture under its name in the session's `paste/` folder while the writer reads
  it. Whatever the writer answered (put, failed, ended for taking over 8 s, ended because the holder is ending), the
  holder waits for it to be gone (500 ms after ending it), removes the file (trying again for 500 ms while the system
  still holds a file the writer has just closed), and only then answers; all of it within the 10 s of the last chunk.
  This is what the claim of the existing tests becomes on Windows: "stored, and the folder is empty", as on a Mac. A
  holder killed while the writer reads leaves the file until the session's folder is cleared (the next picture to
  that session, or its end). The 100 MiB total and the name already there stay claims on Windows too (the upload is
  stored under its name, so the folder is measured); the read-back by name and the modes stay Linux's claims, word for
  word, and nothing on Linux is loosened.
- **The answers are closed.** Bytes that do not begin as their type are `wrong-type`, as on a Mac and checked before
  any writer starts (they were stored and put on no clipboard before). Any other failure is `io` with a fixed text
  that names the clipboard and holds nothing of the picture or the machine, where it was text built from the
  system's own words. The app reads the plain "could not be sent" line from `io`, whatever its text says.
- **Older holders.** A Windows holder of helper 0.4.0 or before, kept by a session across the update, offers
  `clipboard` and is served as it was (no `pictures` field in its launch, no `file.done`); the app takes its tab's
  pictures from a holder that offers `picture`, `clipboard` or `wayland`. A holder that offers none, or a session
  from before beta.30, says "start this tab again" where a Windows tab was told to press Check on the Machines page.
- **For ADR-009.** The change adds to what a holder does on a Windows host: it writes a file in the session's own
  folder and removes it itself, and it starts and ends its own hidden mode while a link and a connection may be going
  away. The adversarial pass is owed and is not the author's (CONTEXT.d fragment of this stage lists what to attack).

## Amendment, 2.1.3-beta.42: the Linux holder writes the stand-in's scripts (stage 5, the Linux part of the helper)

Lane MACP41 (issue #813), stage 5: the Linux part of the one picture request in the helper, and nothing else. The app does
not change: no line of `session.ts`, `helper-route.ts`, `protocol.ts` or `scripts.ts` is deleted (that is stage 6), and a
Linux holder does not offer `picture` yet, so a tab from the app behaves exactly as before.

- **What the holder makes.** From a launch's `pictures` the holder writes the two scripts of the stand-in section, `xclip` and
  `wl-paste`, in `sessions/<sid>/bin/`, byte for byte the app's text (one vector file, `helper/fixtures/standin.json`, read
  by a test on each side, and the real script on a real `sh` on CI). For `programs-path` it also puts `bin` first on the
  program's `PATH` whenever the scripts are there, made or found, as the app's own launch does. For `clipboard` it makes the
  session's data-control socket, as for `wayland`. The stand-in section of this ADR is otherwise unchanged until stage 6.
- **While the app still writes the scripts,** the holder finds the same bytes and leaves them (inode and time unchanged). A
  plain file with other bytes, another mode or owner, or a link, in a script's place is replaced by the staged rename, as the
  app's own script moves over either, and never written through (the session's id is its tab's, so a later holder meets the
  folder an earlier one left, with scripts that name an earlier release's helper); a folder, a socket, a pipe or a device there
  is left as it is and said `in-the-way`. The two writers still differ in seven small ways, all listed in the stage's CONTEXT.d
  fragment: a colon in the folder (the app's shell script writes it, the holder refuses it), relative or empty entries of the
  search path, which search path finds the real tool, a socket, a pipe or a device in a script's place, the word a refused
  name is answered with (`io`), what the end removes (`paste/`, not `bin/`), and the write order (with a folder at `wl-paste`'s
  place the app has already moved `xclip` into place before it says `bin-file-is-a-folder`; the holder looks at both places
  first and writes neither).
- **For ADR-009 (what is written, where, owner, mode, what is refused).** Written: two text files and, if missing, one
  folder, in the session's own folder under the store, the folder 0700 and each file 0700 of the user's own, made new under a
  name of its own and renamed into place (over a plain file or a link that was there, which the rename replaces and never
  writes through); nothing is run by this step. Refused before anything is made: a single quote, a
  backslash, a colon or an ASCII control character in the helper's, the store's or the folder's path (`io`; the closed set
  of `no-reader` has no word of its own and the app is not changed). Refused as `not-private`: a link, a file or another
  user's folder in `bin`'s place, or any mode but 0700; a link is never followed and nothing is written through one. The
  adversarial pass is held for the release candidate by the owner's ruling; the CONTEXT.d fragment of this stage lists the
  surface for it.


## Amendment, 2.1.3-beta.42: the Linux part is switched over (stage 6, Linux switched over)

Lane MACP41 (issue #813), stage 6: a Linux holder offers `picture` in the place of `wayland`, and the app stops writing the stand-in
and the socket's side of it. A tab on any machine now takes pictures by what its holder offers.

- **What the app does.** A tab takes pictures when its holder offers `picture`, or, kept from before, `clipboard` (Windows, beta.30
  to beta.41) or `wayland` (Linux, beta.25 to beta.41); to a holder that offers `picture` the launch carries `pictures`
  (`programs` for Claude Code, `programs-path` where the launch runs no shell text, `clipboard` for Codex) and the holder makes the
  scripts and the socket. The app's `files` script has no stand-in value, there is no `standin` or `wlsock` script, and the
  `clipStandIn` and `wayland` launch fields, the kept-session reads, `asksWayland`, `clipStandInFolder`, the Windows "not needed"
  answers and the socket's own words are gone. An old holder (kept from before) gets what it had: a PNG only for a Codex session on
  a holder that offers `wayland`, nothing for one that offers none (its tab says to start it again). No part of the app reads the
  machine's system for a picture except the two lines that ask Claude Code's and Codex's own key tables which key pastes
  (a test of the source says so).
- **The launch text.** Where shell text runs, every form that put the session's `bin` first on `PATH` still does, after the login
  files, and now only where it is a folder and no link (the holder's own refusal of a link): `if [ -d "<bin>" ] && [ ! -L "<bin>" ]; then PATH="<bin>${PATH:+:$PATH}"; export PATH; fi`. Where no
  shell text runs (a login shell outside the sh family and no command) the launch says `programs-path` and the holder puts `bin`
  first itself, whenever it made the scripts or found them. The app asks nothing of the machine's system: the same text goes to
  a Mac or a Linux machine, and where the holder made no `bin` it does nothing.
- **One owner.** The holder's end removes `paste/`; `bin/` goes with the session's folder by the app's `unsession`, as before.
- **What the holder does with a picture.** It stores it under its name in the session's `paste/` and keeps it for the scripts and the
  socket to read; its first bytes are checked against its name's type before it is kept (`wrong-type`); a session whose assistant
  reads the clipboard itself (the socket serves a PNG only) refuses a `.jpg` name `wrong-type` before a byte, and the app, which
  sends a JPEG only for a PNG over 20 MiB, says Image too large; a session that could not be given pictures answers `no-reader` with
  its closed word before a byte.
- **Stage 5's seven differences, as they landed** (the holder's way is now the only way): a script moved over a file or a link at
  its place (the holder replaces it, and leaves a folder, a socket, a pipe or a device and says `in-the-way`); a colon in the
  session's folder (the holder refuses it for both readers: the session starts with no pictures and the tab says, in the one set of
  words that names no system, that the session could not be given pictures, `io`); a name the scripts cannot hold is `io`; a
  relative or empty entry of the search path is passed over; the real tool is found on the holder's own `PATH`; `paste/` goes at the
  holder's end and `bin/` with the session folder; with a folder at `wl-paste`'s place neither script is written.
- **For ADR-009 (what changed in text, what is written, where, owner, mode, what is refused).** The text a remote launch runs
  changed in each form that puts `bin` first on `PATH`: the login shell of the sh family (the `-c` wrapper), the same after a
  post-connect command, another login shell after a post-connect command (run by the machine's `/bin/sh`), fish and csh (the
  hand-over's tail), and the shell the command opened; each gained the guard `[ -d "<bin>" ] && [ ! -L "<bin>" ]` (a folder and no link, the same refusal of a link as the holder's) and nothing else, and a Mac's argv now carries
  the `bin` argument. A login shell outside the sh family with no command runs no text: the launch says `programs-path`. The PTY's
  environment no longer carries a `PATH` the app changed. What the holder writes is as in the stage 5 amendment, in the session's own
  folder under the store, 0700 for the folders and the scripts, the picture 0600 in `paste/`, all of the user's own; what it refuses
  is as there, with the type check and the `.jpg` refusal above added. The adversarial pass is held for the release candidate by the
  owner's ruling; the CONTEXT.d fragment of this stage lists the surface for it.

## Amendment, 2.1.3-beta.42: the terminal takes a program's copy (2026-12-22, ADR-069)

ADR-069 replaces two lines of this ADR: that the app's xterm has no OSC 52 handler and the threat model forbids one for a
remote terminal (Rejected options), and that for a remote terminal the app neither reads nor writes the local clipboard in
answer to anything the host sends (Security notes). The app still never reads it for a host. It now writes it for a
program's OSC 52, on this computer or a host, within ADR-069's limits, and the threat model says so. Nothing here about
pictures changes: a picture still reaches a CLI by the CLI's own clipboard paste, and what ADR-069 takes is text alone.
