## 2026-12-20 -- MACP41 stage 3: the picture paste proved with real Claude Code and Codex on a machine of each system, in CI (2.1.3-beta.41, #813)

Built on feat/b41-picture-live (from feat/b41-picture-app, 3352a4edf). Stage 3 of "image paste and Snap into a tab on any
added machine": the live proof. No change to what a tab does; the product code changed in one place (below).

### What was built

- `tests/live/remote-paste.live.ts` is one system-neutral check, run by the Linux, Mac and Windows remote helper jobs of
  `ci.yml` and by the Windows to Linux probe. It adds the machine, starts real Claude Code 2.1.332 and real Codex 0.157.1
  tabs through the session helper, and for each paste claims only what the assistant itself showed: its own placeholder in
  its prompt after the key, on the tab that pasted, and the model request (a stand-in model, no account, no secret) whose
  last picture is that tab's picture by decoded pixels and not the other tab's. Nine tests: Add; a Claude Code tab;
  Alt+V from outside the terminal; Snap; a link cut between two pastes; two Claude Code tabs of one account at once;
  a Codex tab (Alt+V, then Snap); a Claude Code tab and the Codex tab at once; and, on the Mac entry only, an account nobody
  signs in to at the desktop (a Claude Code tab on it is told "Nobody signed in there" and nothing is typed).
- The Mac job makes that second account and takes it away again whatever happened. The Windows job runs the check on the
  runner's own OpenSSH with the same two assistants. Reports go in each job's summary; a test that did not run, or did not pass,
  fails the job.
- E20 in `tests/e2e/remote-app-machine.spec.ts`: the built app pastes one picture into a Claude Code tab on the machine (the
  fake CLI drawing Claude Code's prompt) on Linux x64, macOS arm64 and Windows x64, and no picture path appears in a log line.
- `remote-helper-e2e-wsl`: the Windows to Linux probe, a job of its own (dispatch input `remote_helper_wsl`), 30 minutes at
  most, `contents: read`, no `needs`: a static Linux helper built on the Windows runner, a pinned Ubuntu 24.04 WSL root
  filesystem (SHA-256 checked) imported as WSL version 1, the two assistants unpacked from their npm tarballs (integrity
  checked), the distribution's own ssh server on the loopback, then the same live file.
- Product code: one fix in `src/main/paste/helper-route.ts` (the stage 2 review's first leftover). A put refused with
  not-connected after the route waited for the machine's turn asks again whether the tab is still there, and says session gone
  when it is not. Test first (3868e6c17), fix (39d11eeb8). A second test pins the pong boundary of the connection's taken
  keys (ab1c089ca).

### What each pair shows, and the run

A hosted runner cannot reach another, so an app and a machine can only be paired on one runner, over ssh to itself. "The app"
in the live check is the app's paste route under plain Node (its own door, its own copy of the waits), not the built app; the
built app's paste is E20, with a stand-in assistant. Runs below are on 578b64802 (run 50571232574) unless said.

| App's system | Machine | Whole paste with real Claude Code and Codex | Built app (E20) |
|---|---|---|---|
| Linux x64 | Linux x64 | shown: 8 of 8, run 50571232574 | shown, same run |
| Linux arm64 | Linux arm64 | shown: 8 of 8, same run | not run (no app job on arm64 Linux) |
| macOS 26 arm64 | same Mac | shown: 9 of 9 with the no-desktop account, same run | shown, same run |
| macOS 15 Intel | same Mac | helper tests only (that leg installs no real assistant) | not run |
| Windows x64 | same machine | shown: 8 of 8, same run | shown, same run |
| Windows arm64 | same machine | shown: 8 of 8, same run | not run |
| Windows (Node) | Linux in WSL 1 | shown: 8 of 8 in runs 50570087422 (0b4d33b2b) and 50571232574; two earlier runs lost the distribution's ssh server, see below | no |
| Mac app, Linux app | Windows machine | no job can: it needs a Windows computer on another system's runner | no |
| Windows app, Linux app | Mac | no job can: it needs a Mac on another system's runner | no |
| Mac app | Linux machine | not tried (the arm64 Mac runners cannot run a virtual machine; the Intel one would need a Linux image from outside) | no |

Not part of any job: macOS asking before an assistant reads the clipboard (macOS 15.4 and later), a Mac with system integrity
protection on, fast user switching, a picture near 20 MB, real network delays (app and machine share a computer), Snap's own
screen capture except on Windows. The owner sees these in the beta (design section 9).

### The Windows to Linux probe

Version 1 was enough: version 2 was never needed, so its known freeze (actions/runner-images #14938) was never met; the job
still carries a 30 minute limit and its comment names it. The helper, Claude Code and Codex all ran on WSL 1 (kernel 4.4
emulation), and the model stand-in on the Windows side was reached by the distribution on 127.0.0.1 (WSL 1 shares the
loopback). Two runs ended early (50566763434: the distribution's ssh server was gone at the first paste, 2 of 8 passed;
50569425019: gone at the first Add, 0 of 8) with nothing of the assistants or the helper at that point; Claude Code run alone
against a listener there, and the loopback, worked. The next run added a heartbeat held open by one ssh session, a holder that
records when and how the distribution's `wsl.exe` ended, and a louder server log, and ran 8 of 8 (50570087422), as did the one after
(50571232574). The cause was not isolated: the likeliest is that WSL 1 ends an idle instance, which the held session
prevents; nothing here shows it. No Linux "Connect" instruction was drawn for WSL (no vendor page was read for one).

### What the runs found

The live jobs found no fault in the product's picture path. Four faults in the checks and jobs, each read from a run and mended
in new code: (1) Mac, the second account did not answer over ssh (50564673092); the job's sshd reads the runner's own authorized keys by
an absolute path, which the account could not read, and with the runner's key folder opened to read it answered (50566763434);
the cause is inferred, no log of the first refusal was kept; (2) Mac, Codex's npm launcher found no `node` in an ssh exec, so its version and sign-in are now read as the
tab starts it, by the account's login shell (50564673092, 50566763434); (3) Mac, the no-desktop test used a plain terminal
tab, whose launch carries no picture request by design, so it never reached the holder's answer; it is a Claude Code tab now
(50569425019); (4) the WSL job's env named the runner's temp folder, which a job env cannot (the dispatch was refused), and its
stop step failed on an empty list of distributions.

### Which run showed what (the stage 2 record, corrected)

Only jobs that ran and passed are counted; a skipped job is never a green one. Run 50551294447 on 4f7081ea8: 32 jobs ran and
passed, 22 were skipped. Run 50556486612 on d51726520: 34 jobs passed, 20 skipped; Paste e2e (Ubuntu, macOS) and Snap e2e
(Windows) ran and passed; Test on Ubuntu was red, a reading "from today" that fails in the first minutes after midnight,
mended in 3352a4edf. Run 50559534656 on 3352a4edf: 32 passed, 22 skipped (Paste e2e and Snap e2e among them), none red.
Run 50571232574 on 578b64802: 21 passed (the Linux, Mac and Windows remote helper legs, the probe, Helper on every system,
Codex CLI pinned and minimum, askpass, changelog), 25 skipped, none red.

### For the ADR-009 pass (the author does not attack it)

The new test code touches the machine only as the job's own accounts. Worth attacking: the Mac job's second account (a dscl
user with no password, key only, `com.apple.access_ssh`, removed in an always step; the runner's `.ssh` is opened to read for
it); the Windows account forwarder (loopback only); the WSL job's pinned downloads and what it trusts from the distribution's
signed apt archive (one package, openssh-server); and the route fix in `helper-route.ts` (a tab that is gone must never get a
key). Stage 2's surfaces (connection input queue, the one-use press, `file.done` only from the sending connection, closed
answers) are unchanged.

### Open

- The threat model's rows for the app side are not updated yet (stage 2 left it). The helper crate says 0.4.0 where the docs
  say 0.5.0.
- Stages 4 to 7 (Windows and Linux behind `picture`, the setup guidance #814) are not started.
- The WP1 legacy Codex ledger and manifest got two rows (`helper/probes/b41-wsl-setup.sh`, `tests/e2e/remote-app-machine.spec.ts`).
