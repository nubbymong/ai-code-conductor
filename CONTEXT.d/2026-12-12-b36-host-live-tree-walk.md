## 2026-12-12 -- beta.36 lane HOSTKILL: the Windows host live file's tree kill walks by creation time

Lane HOSTKILL (branch fix/b36-host-live-tree-walk, base 0bb580717, into loop/beta/beta35-aggregate).
Tests and CI only: no product code, no changelog line, no app-knowledge change.

### The losses

Four hosted-runner losses since 9 Dec, all in the step "Run the Windows host live file"
(tests/live/remote-windows-host.live.ts), each ending 54 to 56 min into the job with "The hosted
runner lost communication with the server" and no job log; each time the other leg passed the same
step:

- run 48586475762, job 149294253805 (windows-x64), 10 Dec
- run 48984675852, job 150665308108 (windows-arm64), 12 Dec
- run 48985535213, job 150668018824 (windows-arm64), 12 Dec; its windows-x64 job passed the step
  on the same commit
- run 49006259139, job 150734454745 (windows-x64), 12 Dec; its windows-arm64 job passed the step
  on the same commit

The investigator's table (188 jobs since 9 Dec in which the step started, 94 per leg): 4 lost, 2 per
leg; by day 0 of 26 (9 Dec), 1 of 60 (10 Dec), 0 of 38 (11 Dec), 3 of 64 (12 Dec). Against the
beta.36 merges in each job's commit: RNU 3 of 34 with it, 1 of 154 without; CBB2 3 of 34 and 1 of
148; SNAPD1 3 of 32 and 1 of 156; SNAPD12B and SNAPD12C 2 of 22 and 2 of 166; S2.6 2 of 20 and 2 of
160. The loss of 10 Dec predates all of them, identical step code both passed and was lost, and the
app code those merges change is not in the live file's process (its import closure).

### The mechanism found

The live file ends a process and everything under it as the runner's own account, the
administrator of tests/live/windows-host-setup.ps1. tests/live/host-tools.ts walked Win32_Process
by parent id alone (killTreeOf, used by killTree in every round's E12 and by controlWith in every
round's E5 control; the read-only tree too). A process whose parent ended keeps that parent's id;
when a test process takes the id, the walk adopts the unrelated process and everything under it
and ends them. Measured: run 48991976750, job 150688401158 (windows-x64), the std-cmd round's kept
tree read aicc-helper.exe 7288 with vctip.exe 2092 under it (left by the job's own cargo build),
and the kill reading was "killed [7288, 2092]"; the next round read id 2092 as an OpenConsole.exe.
If an adopted tree holds a process of the runner's own chain, the runner ends with no log.

This is the LIKELY cause, not a proven one: no lost run left a record of what was killed. The lane
removes the one mechanism found, and makes a next loss readable.

### What changed

- tests/live/host-tools.ts treeOf: a child counts only when it was made at or after its parent, a
  tie counting, as helper/src/start.rs made_under; CreationDate is read as an instant with its UTC
  offset. A process with no readable creation time is left out with all under it; a root not
  listed, or with no creation time, answers nothing.
- The walk left the host's scripts: tree and controlWith print the process list and end nothing;
  readTree walks it with treeOf. killTree takes that walk (1 to 16 processes) and for each opens
  its handle, reads its CreationDate again, and kills through that handle only when the two match
  (the id cannot pass on while the handle is open); a skip prints its reason (gone, not opened, id
  reused, not ended).
- The live file: E12's kill reads the tree again just before; the control is ended from the list
  it read; E11's holder family walks the same way. reg.exe's three calls end at 30 s and fail by
  name (spawnSync held the process with no limit); a tab's end, or its End, is awaited within 60 s.
- The restart check (tests/live/remote-restart.live.ts cliUnder) is a fourth tree reader. The
  lane's first CI run, 49022983150, failed it on windows-arm64 (job 150788788943: "a process id is
  a positive whole number, not undefined" at readTree, its root not passed); it walks from its
  holder now, and a unit test reads every file of tests/live for tree reads without a root.
- .github/workflows/ci.yml, that step only: the base commit 0bb580717 (the investigator's, reviewed
  with this lane) ends it at 20 min and starts a watcher printing a block each 60 s; this lane adds
  one [ancestry] line at the step's start: from the step's PowerShell up, each process's name, id
  and whether it is alive, ending at a gone or reused parent id.
- tests/unit/scripts/live-host-tools-tree.test.ts (new) and the pins in live-host-tools.test.ts
  and remote-helper-e2e-job.test.ts (the base commit had left the latter red, 2 of 161).

### Proof

- Red first: against the parent-id rule (step 1 moved it to TS as the PowerShell ran it), 5 of 9
  tree cases failed, the vctip.exe case "expected [ 7288, 2092, 8124, 6260 ] to deeply equal
  [ 7288, 8124, 6260 ]"; green after step 2. The wait pins were red on the step-2 live file.
- The generated scripts parse under Windows PowerShell 5.1 and PowerShell 7; the 16-process kill is
  6768 characters, under cmd.exe's 8191.
- Run on the build PC against two throwaway pings only, never the live file: the one sent with its
  true creation time was killed; the one sent 1 microsecond off was skipped as "id reused" and kept
  running; an id that had ended read "gone".

### The first readings (CI runs 49022983150 and 49025096497)

- The ancestry line, both legs, both runs: the runner's chain is alive from the step's PowerShell
  to wininit.exe (pwsh.exe < Runner.Worker.exe < Runner.Listener.exe < hosted-compute-agent <
  svchost.exe < services.exe < wininit.exe), and wininit.exe's own parent id is free in two of the
  four ("720 gone", x64 of the first run; "748 gone", arm64 of the second) and held by a later
  svchost.exe in the other two. A free id can pass to a test process. Under the parent-id walk, a
  tree holding that process would have taken in wininit.exe and every process under it, the
  runner's own chain among them. This is a path the readings show is open, not a record of a loss.
- The new kill on the runner (x64, second run, each round's E12): it ended the helper, and read its
  console and CLI as "gone" (they ended with it), nothing left. The E5 control's cmd.exe, conhost.exe
  and PING.EXE read "gone" in every round: the control's own ssh session ends them when it closes,
  before the second session's kill.
- The watcher printed a block each 60 s and ended with the step ("[watch +536s end]", x64;
  "[watch +313s end]", arm64, second run).

### The review round (an independent review of the lane: two minor defects, one deviation, three nits; all answered)

- A late End no longer passes a round silently. The kept round's cleanup bounds the second tab's
  End at 60 s; the first form noted a timeout in the readings and let the round pass, where before
  the limit an End that never settled hung to vitest's 300 s and failed the round. Now the late End
  is always noted, thrown when the round itself passed (a flag set as the try's last line), and only
  noted over a round that already failed; the cleanup's own lines run before the throw.
- E12 checks that its second read names the holder the first read found. killTree's re-check
  holds an id to the walk it is given, and E12 makes two walks (the holder's family, then the tree
  read again just before the kill). Had the holder ended between them and its id passed to a new
  process, that process would have been ended as the holder and E12 still passed. The second
  read's root must now carry the creation time the first read gave that id, or the round fails
  before it ends anything.
- The watcher's end block gets a 5 s wait on each of its three CIM reads (the start and each tick
  keep 20 s). The step waits 30 s for it; at 20 s each a stuck WMI took 60 s, and the block was lost
  in exactly the case it is for. Left as it was: a tick block already running when the stop file is
  written still takes up to its own 60 s on a stuck WMI, and the step ends that watcher at 30 s
  (the step's result is not affected).
- Two comments: the fixture says row 3416 is not in run 48991976750's reading (its name and parent
  are added for context), and treeOf says why made_under's second bound (a child no later than the
  listing) is not needed (each row's creation time is read in the same Win32_Process query as its
  ids, and the kill reads it again through a held handle).
- The pins are red without each fix (a mutant for each, restored after): the late End never
  thrown, the old note-only catch, the identity compare dropped, and the end block back at 20 s.
- Not a defect, recorded: the lane was dispatched twice before this round (run 49022983150 failed
  the restart check on a fourth tree reader that the scoped change broke; 49025096497 passed at
  attempt 1), against a brief that asked for one dispatch; nothing was re-run. This round has one
  more dispatch, for the live file and ci.yml changes above.

### ADR-009 note (for the pre-stable round)

.github/workflows/ci.yml is touched, CI only: one step of the remote-helper-e2e-windows test job
(its time limit, the watcher, the ancestry line, and, in the review round, the watcher's end block's
CIM waits). The watcher and the ancestry line read process names, ids, counts, CPU and memory
only; no secret, token or input reaches them, and neither changes the step's command or result. No IPC, preload, MCP server, PTY argv, credential, updater or
webPreferences code, and no dependency, is touched.
