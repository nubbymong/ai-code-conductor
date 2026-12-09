## 2026-12-09 -- beta.32 lane L17bn, the independent recheck of lane L17b's fix round: four findings and a CI failure (planning #552)

Plan v3.3 lane L17bn, on branch feat/b32-l17b-services, on top of d7a27abce. The owner approved
the beta.32 scope on 2026-12-08 ("Yes", with #566 and the sidebar refresh added the same day)
and said "Dont worry just get on with it i trust your judgement" to the build. The owner's
standing rule for bugs that were already there, quoted exactly (2026-11-01): "pre existing
issues need to be fixed ... not left ... we dont just leave things as issues what are they - if
they need to be fixed we fix them". The owner's rule for UI text (2026-12-08): no explanatory
sentences; a state plus 1-3 word actions (planning #565). An independent Opus recheck of the
lane's first fix round found two MINORs and two NITs in the Services overlay, and the
orchestrator found a MINOR in CI. All five are fixed here.

### What changed

- MINOR 1, a machine whose tab gave up its link read healthy and reachable again. The 'lost'
  rule needed an open tab (`inUse`), and a tab whose link was given up on exits its process and
  leaves that count. Now:
  - `src/main/remote-helper/session.ts` (`RemoteDriver.connect`): after every try has failed for
    a tab that had a link, is still open, and was not answered with a final word of the machine
    (a holder that is gone is one), it notes the machine (`noteLinkGivenUp`, in
    `src/main/helper-health.ts`). A first link that was never made, a tab being closed and a
    holder that is gone note nothing.
  - the collector gives each machine `lostAt`: when a tab gave up its link there, while no link
    to the machine has opened since (`src/shared/service-health.ts`, one typed number). A machine
    only the note knows is listed too.
  - `servicesModel.ts`: a card reads "unreachable" (needs you, Reconnect, last seen from its last
    link or answer) when there is no link, `lostAt` is set, no Check has answered after it, and a
    tab of that machine is still open in the app with its process ended
    (`endedTabsByMachine`, from the session store: the tab's kept session's machine, else its SSH
    target). It stays so until a link opens, a Check answers after the loss, or the tab is closed.
    A tab that ended with its link not given up on (its CLI finished) leaves the machine as its
    last Check said, and a tab that starts again is the wait below.
- MINOR 2, a new tab showed a false "unreachable" while it started. The wait counted from the
  latest of the last link, the last answer and main's start; a machine idle for hours had
  all three old. Now the panel keeps, per machine, when it first read the machine with tabs open
  and no link (`waitStarts`, the snapshot's own time, kept while it stays so, forgotten once a
  link opens or no tab is open), and the wait counts from the latest of that, the last link or
  answer, and main's start. The "Last seen" line is built from the last link or answer only; main's
  start is never printed. Costs one thing, said so: a machine whose tabs have had no link for a
  long time reads "reconnecting" for 2 minutes after the overlay first reads it, instead of
  "unreachable" at once.
- NIT 3, a short flicker to "No report" after a reconnect. A holder whose link drops and comes
  back keeps its last report and the time it was read as well as its error count and ask time
  (the same 30 minutes and 256 holders as before), with its errors since a report at none: its
  machine goes on showing the held figures, and the Report age says how old they are, until the
  holder is due again. No "no report" event or log line is written for it.
- NIT 4, two differences in the action. This computer's "not installed" had a Start, which runs
  the self-test and can only end "Not started" with no helper program: it has none now (v3 draws
  Start for the stopped state only). And the menu leads with the state's action while the state is
  on its way too, as v3's menu does for any state that is not ok: Start as This computer starts,
  Reconnect as a machine reconnects (`lead`; the button on the card is still drawn only while it
  needs you).
- MINOR 5, the Windows set-up's host key (CI, an older problem). Run 48195568386 failed only
  the Remote helper e2e job on windows-arm64, at the system's ssh-keyscan. The brief called it a
  race with a freshly started sshd. The run's own log says otherwise: the set-up's F1-service
  line (service Running, ports 22 and 2223 both answering) is written 0.4 s before the keyscan
  line, which reads "choose_kex: unsupported KEX method sntrup761x25519-sha512@openssh.com" after
  the server's banner. The sshd in that run was the pinned download that replaced a capability
  install that "did not finish in 10 minutes" (the F1-server line), so the system's own
  ssh-keyscan.exe was older than the server it scanned. A wait or a retry cannot mend that (the
  wait already existed: 40 tries of half a second for each port, before the scan). So
  `tests/live/windows-host-setup.ps1` no longer scans: it reads the host key from the key file the
  config's HostKey names (`ssh_host_ed25519_key.pub`) once sshd answers on both ports (20 tries of
  half a second at most, and a line saying what was missing), and writes the known_hosts lines a
  scan writes (the bare address for port 22, `[address]:port` for 2223). Both Windows steps of
  ci.yml run that one script, so both are mended; the Linux and macOS steps scan a server of
  their own OS's version and stay as they are. The pin is in
  `tests/unit/scripts/remote-helper-e2e-job.test.ts`. This could not be run on a Windows runner
  here: the next dispatch of the windows legs is the proof.

### Decisions taken inside the round

- The given-up note is in `RemoteDriver.connect`, not in the exit handler of the tab: only
  there is a link that stayed down told apart from a holder that is gone, a tab that was
  closed and a first link that was never made. The tab's exit code alone (LOST_EXIT_CODE) also
  covers "another connection took this terminal", where the machine is fine.
- The store's tab count is by the tab's process having ended (`ptyExited`), not by a
  "disconnected" status: that status is never set for a tab through the helper.
- A Check that answers after the loss clears it: Reconnect (a Check) then mends the card, as its
  label says, though the dead tab is still there; the tab has its own Reconnect on its notice.

### Files outside the lane's list, again

- `src/main/remote-helper/session.ts` (one import and one call, as the first fix round's one
  line) and `tests/live/windows-host-setup.ps1` (the CI finding names it), with
  `tests/unit/remote-helper/session.test.ts` and `tests/unit/scripts/remote-helper-e2e-job.test.ts`
  for their pins. Nothing in the SSH statusline blast radius is touched.
- Corrected in place in the lane's own fragment (`2026-12-08-b32-l17b-services-overlay.md`): the
  A20 note's list of what is kept past a connection, and the review round 1 sentence about what
  the wait counts from.

### For #320's pre-stable round (no adversarial pass in this beta)

- A21 (L17bn) What reaches the window: one new typed number in the helpers' snapshot, `lostAt`
  (a time, or null), written by the app's own remote-driver code through `noteLinkGivenUp(machine
  device id)`; the id is the app's own record's, never one a machine sent. The note map is bounded
  at 256 machines (the oldest goes), holds numbers only, and is read by the collector alone. No
  channel, argument or preload surface is added or changed.
- A22 (L17bn) The overlay reads the session store for tabs on a machine (their ended state and
  their SSH target, both the app's own records) and draws nothing of them but a count that
  decides a state word.
- A23 (L17bn) The Windows CI set-up writes the runner account's known_hosts from the sshd's own
  public host key file instead of a scan of the server; it runs only on CI runners, on throwaway
  accounts, and reads no secret (a public key file).

### Scope of what was run

- Unit tests, each touched file run through the repo's own runner on explicit files:
  `tests/unit/renderer/services-overlay.test.tsx`, `tests/unit/main/helper-health.test.ts`,
  `tests/unit/remote-helper/session.test.ts`, `tests/unit/scripts/remote-helper-e2e-job.test.ts`,
  `tests/unit/renderer/conductor-services-panel.test.tsx`, and the 82 files that import the
  touched sources (the remote helper's, the main-process handlers', the renderer's), all green;
  five files marked as host-quarantined were not run here (CI runs them): clip-stand-in-sh,
  kept-gone-exit-status-real, post-connect-sh, session-folder-real-shell,
  sweep-earlier-helpers-sh. The WP1 legacy gate (tests/wp1/legacy-codex-gate.test.ts) was run first and last. 35 mutants, each
  red under its own test.
- Not run here: the real-app step S1 and the live files (they need a runner), and the Windows
  set-up script itself (parsed here, no PowerShell parse error, ASCII only).

### Open points

- The first reading of a machine with a long-stuck tab shows "reconnecting" for 2 minutes
  before "unreachable" (the cost named under MINOR 2). A start time for each tab from main
  would remove it; it is one more field on the Machines list, not built here.
- Finding 5's brief named a race; the log shows an older client. If the next Windows dispatch
  fails in the set-up again, read the first failing line before adding a wait.
