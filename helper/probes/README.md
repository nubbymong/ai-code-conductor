# Probe P7: does the holder survive the app and the installer?

The question (ADR-030, probe table): on Windows, does a detached holder, and the
terminal child it holds, keep running when the app quits and when the installer
runs silently over the app? The answer decides how beta 6 starts the helper
holding local sessions. It is run by the session on the Windows VM, not on the
owner's own session, and not in CI.

## What you need

1. The `helper-windows` artifact from the `Helper (windows-2025)` CI job of the
   branch under test. It holds `aicc-helper.exe` and `aicc-fake-cli.exe`
   (and a copy of the script). Unpack it into a folder of its own.
2. An installer of the app (the `.exe` from a release candidate build), and the
   app already installed on the VM, so the installer runs over it.
3. A session of the kind the app is installed from (elevated for a per-machine
   install).

## Run it

```powershell
.\p7-windows-survival.ps1 -HelperDir C:\p7\helper-windows -Installer C:\p7\Setup.exe
```

Useful options: `-InstallerArgs` (default `/S`, silent for NSIS), `-PlaceUnder`
(copy the programs into a folder, for example one inside the app's install
folder, and run them from there), `-KeepHolder` (leave the holder up at the end).

## What it does and reports

1. A hidden stand-in "app" starts the holder with `hold --detach` and stays up.
2. It records the holder and the child (pid and start time) and whether the
   holder is in a job object, then attaches once and sees the fake CLI banner.
3. It kills the stand-in app's whole process tree. **Reported:** holder alive,
   child alive.
4. It runs the installer silently and waits. **Reported:** installer exit code,
   holder alive, child alive.
5. A new process attaches from the offset it last saw, types a line, and reads
   the answer; another attaches from offset 0. **Reported:** live input works,
   replay works.
6. It ends the holder and checks nothing it started is left running.

The last line is `P7 RESULT: PASS` or `P7 RESULT: FAIL - <reasons>`. The full
record is `p7-result.json` in the work folder it prints. Exit code 0 pass, 1
fail, 2 could not run.

## Reading the answer

- **Holder or child did not survive the app quitting:** the helper must start
  outside the app's process tree or job (the holder already asks to leave its
  job; if the job forbids that, `holder_in_job` is true and the start must change).
- **They survived the app but not the installer:** the installer ends them, or
  replaces a file they run from; try `-PlaceUnder` with and without the install
  folder, and record which.
- **Everything survived but replay failed:** a ring or transport problem, not a
  survival problem; it does not change the answer to P7.

The probe uses the skeleton's file-based transport, not the real local
transport, so it answers the survival and replay question only. Record the
result in ADR-030's probe table.

## Status: answered, and superseded

P7 ran on 2026-11-15 against the 2.1.3-beta.5 skeleton; the answer is in
ADR-030's probe table. In beta 6 the local transport (protocol section 15)
replaced the file-based one, and the `hold --dir`, `attach` and `end` commands
this script drives are gone. To run it again, use the `helper-windows` artifact
of a 2.1.3-beta.5 build. Survival over the new transport is covered by
`tests/probe_transport.rs` in CI, short of the installer step.

# Probe P16: what does one helper process per hook event cost on Windows?

`p16-windows-hook-cost.ps1` (ADR-030, probe table; it gates hooks through the
holder, and a FAIL means declared exception 11). Run it on the Windows test
machine, not in CI, from an administrator session (it reads Defender's
exclusions to confirm Defender is as shipped), with the signed per-user copy
of the installed app's helper:

```powershell
.\p16-windows-hook-cost.ps1 -Helper "$env:LOCALAPPDATA\AI Code Conductor\helper\<version>-<12 hex>\aicc-helper.exe" -Store "$env:TEMP\p16-store" -Claude <path to claude.exe>
```

It watches how `claude.exe` starts a command hook (step 0), holds one empty
session in a throwaway store, then starts `aicc-helper list` behind that same
launcher 300 times at 2 a second and 50 times back to back, counting the wall
time and the CPU time of every process in each chain. Beside the verdict it
reads the CPU of Defender's own process, the holder and the whole machine,
times one first start of a fresh copy of the helper, and times a loopback
HTTP POST for reference, taken the way the hooks gateway takes it (a new
connection each time, the token checked, the body parsed). The pass line is
in the script's header and was fixed before measuring; only the plan's
schedule gives a verdict, and any other is a check run. It refuses a helper
that is not the installed app's signed per-user copy, a store folder that
already exists (or whose parent does not), an output folder inside the
store, a path the launcher's shell would change, a schedule that would
outlast the holder's 600-second away clock, and a missing node. It cleans up its
holder and the store it made in a `finally` block, then looks for anything
of its own still running. The last line is `P16 RESULT: PASS`, `FAIL -
<reasons>`, `CHECK RUN - <...>` or `COULD NOT RUN - <reason>` (exit 0, 1, 3
or 2), with `; clean-up incomplete: <what>` added (and exit 2) when
something was left or could not be checked. The raw runs are
`p16-runs.csv`, and the result files write personal paths as placeholders.
The answer is in ADR-030 after the P7 result.

# Probe P18: how do Claude Code and Codex start a tool server on Windows?

`p18-windows-tool-server-start.ps1` (ADR-030, probe table; it gates tools
through the helper, S15). The helper's relay mode is a program a CLI starts as
a tool server over standard input and output; this probe registers a stand-in
for it (`p18-stand-in.cjs`, run by a copy of the machine's own `node.exe`) with
each CLI's own add command and records how the CLI starts it and ends it. Run
it on the Windows test machine, not in CI, from an administrator session (it
follows processes with WMI's process start and stop events):

```powershell
.\p18-windows-tool-server-start.ps1 -ClaudePath <path to claude.exe> -CodexPath <path to codex.exe> -OutDir <folder>
```

Each CLI runs in a fresh environment with every per-user folder in the probe's
own temporary folder (TEMP must be a path with no space; it refuses one that
has), no account and no API key; every API address it sets is on this machine
(Codex's model provider is a local stand-in that refuses every request). For
each CLI it runs the CLI's connection check (for Codex, a `codex exec` run whose
turn is refused) three times with the stand-in in a folder with no space in its
path, once from a folder with one, and once more with the stand-in holding its
first request while the CLI is ended from outside, and lists what is left 2 s
and 10 s after each end. The pass line is in the script's header and was fixed
before measuring. It cleans up in a `finally` block, each process stopped only
after its name and start time are checked. The last line is
`P18 RESULT: Claude Code <...>; Codex <...>` (PASS,
FAIL, CANNOT MEASURE, CHECK RUN or NOT RUN for each) or `P18 RESULT: COULD NOT
RUN - <reason>`, with `; clean-up incomplete: <what>` added (and exit 2) when
something was left; the exit codes are in the script's header. The record is
`p18-result.json`, with personal paths written as placeholders. The answer is
in ADR-030 after the P16 result.

# Probe P19: after a re-attach that starts mid-stream, does a resize make the CLI redraw?

`p19-record.cjs` (ADR-030, probe table; it decides whether the holder must
repaint a terminal on attach, S13). A held terminal whose ring no longer holds
its first byte is replayed from the middle of its output; this probe measures
whether a resize then makes Claude Code and Codex draw their whole screen
again. It runs each program on a terminal of 120 by 40 with node-pty (on
Windows on node-pty's bundled ConPTY and on the system's, `--conpty both`),
in a fresh environment with every per-user folder in its own temporary folder,
no account and no key of anyone's. Each CLI is pointed at
`p19-model-stand-in.cjs`, a server on a loopback port that streams one fixed
reply of 300 lines, so it reaches its prompt and runs one turn without a
sign-in. `p19-scenarios.json` holds the keys typed, the marks and the reply.
Run it on the Windows test machine from a checkout of the repository (its
node_modules give node-pty and @xterm/headless at the versions package.json
names; it refuses any other):

```powershell
node p19-record.cjs run --root <checkout> --out <folder> --claude <path to claude.exe> --codex <path to codex.exe> --conpty both
```

In CI the `probe-p19` job of ci.yml runs it on windows-2025, macos-latest and
ubuntu-latest, only on a dispatch that names it:
`gh workflow run ci.yml --ref <branch> -f probe_p19=true`.

At each mark (a CLI's first screen, its ready prompt, the middle of the reply,
after the reply; the shell after 300 lines of output) it makes a second
terminal fed only the last 64 KiB (or the second half when there is less),
cut at a byte as the ring cuts, and compares its rows with a terminal fed
everything, 2 s after each of three steps: nothing, a resize to the same size
(what the app sends after an attach today), and a nudge (one row shorter, then
back 300 ms later). The decision lines are in the script's header and were
fixed before measuring. It cleans up in `finally` blocks: a process counts as
its own only when it started after its parent, and each is stopped only after
its name and start time are checked. The last line is
`P19 RESULT: ...` with a verdict per CLI (REPAINTS, DOES NOT REPAINT, CANNOT
MEASURE, NO VERDICT or CHECK RUN; per ConPTY on Windows; naming any state that
was already equal before any resize) or `P19 RESULT: COULD
NOT RUN - <reason>`, with `; clean-up incomplete: <what>` added (and exit 2)
when something was left. The recordings (every chunk with its offset and time)
and `p19-result.json` go to `--out`; the result writes personal paths as
placeholders, and both name the probe code by the sha256 of its three files.
The answer is in ADR-030 after the P18 result.

## P19, second run (plan 2.1.3-beta.12, section A2)

The same probe, asked three more things; the decision lines are in the
script's header, written before measuring.

- **The modes.** At each mark and after each step it also records, for both
  terminals, what xterm.js says of the terminal's modes: the screen in use and
  every field of its `modes` (bracketed paste, mouse reporting, application
  cursor keys, the application keypad, focus reporting and the rest). Each
  mode gets KEPT, LOST or NO VERDICT per CLI, per system and per ConPTY.
- **Codex's other screens.** A short turn of its own (30 lines in 1.5 s, the
  stand-in's second reply; once the screen is full Codex redraws it for each
  new line, about 6 KB, so 40 lines were over the cap), recorded in the
  middle of the reply with no resize and measured after it; a draft typed
  while that turn runs (the queue hint); a config that rebinds the shortcuts
  key to F6; and two attempts of up to 60 s each: the agents form of the
  hint row (`← for agents`, the default composer in Codex 0.170.0) and a
  warning count on the hint row (a config with an MCP server that cannot
  start). A record-only screen is recorded to its mark and 300 ms on. The
  queue, rebound-key, agents and warning launches run once each; the short
  turn runs three times, like the first run's launches.
  `P19 SIZES` says which recordings would be over the screen corpus's cap of
  256 KiB.
- **C7's recording hold.** C7's recording hold (2.1.3-beta.17)
  ran the same recorder with `c7-scenarios.json`: every
  launch with the warning launch's config, a draft typed at the idle composer,
  a wrapped draft, a paste and a draft after a reply.
- **7.4's recording hold.** 2.1.3-beta.18 section 7.4's recording hold
  ran the same recorder with `h74-scenarios.json` on
  Codex 0.172.0: GPT-6.1 Terra picked in Codex's own `/model` picker for the
  session, the idle composer, then one turn, every mark record only. Run 1 of
  its long-prompt launch is the screen corpus's `codex172` ready and
  after-reply on both ConPTYs; run 1 of its short-prompt launch, whose footer
  wraps onto two rows, is its wrapped-after-reply on both ConPTYs
  (2.1.3-beta.19 section 4).
- **A sent message (2.1.3-beta.43).** `claude-sent`, and `claude-sent-ax` with
  the screen reader mode (a program's `env`), record how Claude Code draws a
  message you sent: typed over two paragraphs, pasted, and above an API error
  the stand-in answers to a message that says `p19 error 429` or
  `p19 error 529`. The 429 has a launch of its own: a message that got no
  answer goes again with the next request, so a 429 asked for after a 529 is
  answered as the 529 again. `claude-sent-sub` asks for the same limit signed
  in with a made-up subscription token (no API key; every other network address
  closed to it), where the stand-in also answers the headers Claude Code reads a
  subscription's limit from. The stand-in reads every message since the model's
  last answer: on a session's first turn Claude Code puts a message of its own
  after the typed one. Record only; the Watchdog's mask and send gate are built
  on these rows. Recorded in CI run 51484706369 on Linux, macOS and Windows
  (both ConPTYs), Claude Code 2.1.328: under a sent message the limit is a
  flush-left API error row under a blank one (API key), an `error:` row with a
  screen reader, and on a subscription a row with the result marker directly
  under the message; no indented row without a marker directly under a sent
  message. The indented two-row warning-sign notice ("Usage limit reached", then
  "Continuing automatically") stands under the input box.
- **The console hosts, on Windows.** After each program's end its console
  hosts are counted 1, 2, 5, 10, 30 and 60 s after node-pty reported the exit,
  before anything of that run is stopped, while the next run goes on.
  `P19 CONSOLE HOSTS` reads ENDS BY ITSELF, STAYS or IN BETWEEN per ConPTY.

Codex 0.170.0 in CI is a dispatch that gives the version as well; the
Codex conformance job then runs its extra leg for that version too:
`gh workflow run ci.yml --ref <branch> -f probe_p19=true -f codex_rc_version=0.170.0`.

One more row, on the test machine only: Codex without `--no-daemon`, so with
its background server, in the same elevated SSH session (RUNS A TURN or
FAILS with what the screen showed). It runs only when named:
`--only claude,codex,shell,codex-daemon`.

Thirty-three of this run's recordings are in the screen corpus
(`helper/fixtures/screens/`, checked by `tests/unit/shared/screen-corpus.test.ts`,
where the program `codex170` is Codex 0.170.0, `codex172` is 0.172.0 and `codex`
is 0.157.1). Each is
run 1 of its launch up to its state's `mark-end` line: every line before it, in
order, without the `exit` line and earlier `mark-end` lines, a mark keeping only
its state; the chunks decoded as one UTF-8 stream (a character split across two
reads joins the second) and each offset counted over that text. The Windows ones
are the test machine's, the others GitHub's runners'. Which ones were kept is
the plan's order of keeping, listed in the test with what was left out. The
answer is in ADR-030 after the P19 result ("P19, second run").

# Probe P20: what do Claude Code and Codex do once the app run that started them is gone?

`p20-probe.cjs` (ADR-030, probe table; it gates S16's second half, steps 2, 4
and 6). Three questions, each the CLI's own behaviour, not the app's:

- **(a) A hook endpoint that is gone.** Claude Code's http PreToolUse hook (the
  entry `buildHooksBlock` writes) and Codex's hook forwarder
  (`scripts/ccc-codex-hook.cmd` and `.js`, given by `-c` as the app gives it)
  against an endpoint that refuses the connection, answers 401, answers 404
  (what the hooks gateway answers a session it does not know) or never
  answers, beside a control that answers 200 `{}`.
- **(b) Files read again.** Whether Claude Code reads its `--settings` hooks
  again (the PreToolUse URL changed in the file between two turns) or its
  `--mcp-config` again (its tool server ended, the file now names another,
  then `/mcp` and Reconnect).
- **(c) The tool list.** Whether each CLI sends `tools/list` again after
  `notifications/tools/list_changed`, and names the added tool in its next
  turn.

Each CLI runs on node-pty (on Windows on node-pty's bundled ConPTY), in a fresh
environment with every per-user folder in the probe's own temporary folder, no
account and no key of anyone's. `p20-model-stand-in.cjs`, served from the probe
on a loopback port, answers a turn with a tool call that reads a file in the
run's folder (Claude Code's Read; Codex's shell tool, with approvals off in its
own config), so a hook runs before a real tool. `p20-tool-server.cjs` is the
stand-in `conductor` tool server; it declares `listChanged`, as the app's tool
host does, and adds a tool when the probe asks. Run it on the Windows test
machine from a checkout of the repository (its node_modules give node-pty and
@xterm/headless at the versions package.json names; it refuses any other):

```powershell
node p20-probe.cjs run --root <checkout> --out <folder> --forwarder <checkout>\scripts --claude <path to claude.exe> --codex <path to codex.exe>
```

`--only` takes case names or prefixes (`claude-a`, `codex-c`, `claude-b-mcp`),
`--runs` the runs per case (3 for a verdict) and `--cap-s` how long a turn may
wait on an endpoint that never answers (720). The runs of one case run side by
side; the cases one after the other. A CLI's (a) lines are checked against its
control only when `<cli>-a-ok` is among the cases run: `--only` without it
prints them with no control, and they are then not plan verdicts. The decision
lines are in the script's header and were fixed before measuring. It cleans
up after each case and at
its end: a process counts as its own only when it started after its parent,
and each is stopped only after its name and start time are checked. The last
lines are `P20 (a)`, `P20 (b)`, `P20 (c)` and `P20 RESULT: ...`, or
`P20 RESULT: COULD NOT RUN - <reason>`, with `; clean-up incomplete: <what>`
added (and exit 2) when something was left. The record is `p20-result.json`,
with personal paths written as placeholders and the probe code named by the
sha256 of its three files. The answer is in ADR-030 after the P19 results.

# Probe P21: can the helper's capture mode capture each display on Windows?

`p21-capture.cjs` with `p21-windows.ps1` (ADR-030, probe table; it gates Snap
on Windows, S8). It runs on the Windows test machine, and its console half also
in CI (see below), with the helper of a green
`Helper (windows-2025)` job (the `helper-windows` artifact) and measures
`aicc-helper capture` (protocol section 15, "Capturing the displays") from two
places: the signed-in user's console session, where Snap would run it, and an
SSH session, which has no desktop. A console run is started by a scheduled task
that runs only while that user is signed in, not elevated; the probe signs
nobody in, so the console session must be signed in already (on 2026-11-22 the
test machine's auto sign-in had signed nobody in); the task is removed in every
case. For each run it
records the exit code, the time from the start of the process to its exit, the
message, the line and, for each display the line names, the picture's header,
length and whether every pixel is black, against what Windows lists itself
(each display's mode and DPI, read by PowerShell). The pictures are read and
deleted at once; none is kept.

```powershell
node p21-capture.cjs console --helper <aicc-helper.exe> --out <folder> --label console-100
node p21-capture.cjs console-scale --out <folder> --label set-125 --set 125
node p21-capture.cjs console --helper <aicc-helper.exe> --out <folder> --label console-125
node p21-capture.cjs console-scale --out <folder> --label set-back --set 100
node p21-capture.cjs measure --helper <aicc-helper.exe> --out <folder> --label ssh --session ssh
node p21-capture.cjs verdict --out <folder> --console console-100,console-125 --ssh ssh
```

`console-scale` sets the primary display's scale in the console session with
the display configuration call the Settings page makes, so no sign-out is
needed; the last `console-scale` above puts the scale found back (nothing puts
it back by itself, so a run that stops before that step leaves the new scale).
The decision lines are in the
script's header and were fixed before measuring: per scale, CAPTURES when 3 of
3 console runs exit 0 within 2 s and write every display Windows lists, at its
size and DPI, as a picture that is not all black; from the SSH session, FAILS
CLEANLY when 3 of 3 runs exit 3 ("no desktop") within 10 s with a message and
leave no file. When no second scale can be set, the line says why; mixed
scaling is measured only with two displays. The last lines are `P21 CONSOLE
<label>`, `P21 SSH`, `P21 SCALES`, `P21 MIXED SCALING` and `P21 RESULT: ...`,
or `P21 RESULT: COULD NOT RUN - <reason>`; each reading is `p21-<label>.json`
in the output folder. `console` stops with COULD NOT RUN when its task has not
started 15 s after it was started, as when nobody is signed in on the console.

In CI the `probe-p21` job of ci.yml takes the console reading on windows-2025,
in the runner's own session, with a helper it builds there and checks its
imports, only on a dispatch that names it:
`gh workflow run ci.yml --ref <branch> -f probe_p21=true`. It runs
`measure --session console`, then `verdict --ssh-not-run <why>`, so its SSH
line reads `P21 SSH: NOT RUN - <why>`; the readings are uploaded as
`probe-p21-windows-2025`. It is green whenever the probe ran to its end,
whatever the verdict says, and red only when it could not run or the program
it built fails the import check.

The answer is in ADR-030 after the P20 result. From the SSH session (the
Windows test machine, 2026-11-22): FAILS CLEANLY (3 of 3 runs exited 3 in 13 to
61 ms, no file left). From a session with a desktop (the GitHub Windows runner,
2026-11-23, CI run 45091643024): CAPTURES (3 of 3 runs, 50 to 62 ms, one
display of 1024 by 768 at 100%). Not measured: the test machine's own console
(nobody was signed in there), a session that is not elevated, Windows 11, a
second scale, mixed scaling.

# Probe P11: does a CLI attach an image from an inserted path like its own paste?

`p11-probe.cjs` with `p11-model-stand-in.cjs` (ADR-030, probe table; it gates
image paste through an inserted path, S17 and D5). It runs Claude Code and Codex
on node-pty (on Windows on node-pty's bundled ConPTY, as the app gives a local
session), in a fresh environment with every per-user folder in the probe's own
temporary folder, no account and no key of anyone's. Each CLI is pointed at the
stand-in model, served from the probe on a loopback port. The stand-in records
whether the turn carries an image and which picture it is: by its SHA-256, or by
its width and height when a CLI encodes it again. The picture's bytes are never
kept. Codex runs with `--no-daemon` and the model gpt-5.5, with its update check
off. Run it on the Windows test machine from a checkout of the repository (its
node_modules give node-pty and @xterm/headless at the versions package.json
names; it refuses any other):

```powershell
node p11-probe.cjs run --root <checkout> --out <folder> --claude <path to claude.exe> --codex <path to codex.exe>
```

`--only claude` or `--only codex` runs one CLI (a run of Codex alone prints the
X1.2 line with Claude Code as not run), `--forms` runs a subset of the forms,
and `--runs` sets the runs per form (3 for a verdict). The picture is a 96 by 64
JPEG kept in the script. It is written as Snap names one into the app's default
screenshots folder under the run's own local app data, a path with spaces. Two
forms get a verdict, 3 runs each: `paste` (the path as a bracketed paste, then a
space and the sentence 1.5 s later, then Enter 0.7 s after that) and `typed`
(today's form: the sentence and the path as one write, then Enter). Two more run
once each, with no verdict: `paste-plain` (a path with no space) and
`paste-quoted` (the path in double quotes). The decision lines are in the
script's header and were fixed before measuring: ATTACHES when the turn carried
the picture in 3 of 3 runs, NOT when it reached the model with no image in 3 of
3, CANNOT MEASURE when no turn came in 3 of 3, otherwise NO VERDICT. It cleans up
after each run and at its end. A process counts as its own only when it started
after its parent, and each is stopped only after its name and start time are
checked. The last lines are `P11 Claude Code ...`, `P11 Codex ...`,
`P11 FOR X1.2: ...` and `P11 RESULT: ...`, or
`P11 RESULT: COULD NOT RUN - <reason>`. When something was left,
`; clean-up incomplete: <what>` is added and the exit code is 2. The record is
`p11-result.json`, with personal paths written as placeholders and the probe
code named by the sha256 of its two files.

The answer is in ADR-030 after the P21 results. On the Windows test machine
(2026-11-23; Claude Code 2.1.330, Codex 0.157.1), both CLIs ATTACH the path as a
bracketed paste and do NOT attach it as typed text, 3 of 3 runs each.

C6 (2.1.3-beta.17) read Codex's side on P11's stand-in with a scratch copy of
this probe's run code (no build): the placeholder showed 251 to 314 ms after
the paste (8 of 8); Ctrl+U takes the placeholder and its picture back (4 of 4);
one Backspace does not (ADR-030, the C6 reading).

The stand-in can also hold a Codex turn open (2.1.3-beta.42): a run named
`hold-<name>` gets no reply until the caller releases it, with its text or with
a scripted tool call, and `stream-<name>` gets the start of a reply first. The
codex-conformance job uses it, with its own tool server (`p11-tool-server.cjs`,
one tool that marks that it ran), to type into the real Codex while it works.

# Probes P3 and P6: does a holder outlive the ssh logout, and is an exec's PATH the login PATH?

`p3-p6-linux.cjs` (ADR-030, probe table; P3 gates remote sessions through the
helper, P6 one-shot commands only). It runs on the test PC against remote Linux
hosts, and the only programs it starts are ssh and scp. It needs the static
Linux helper: the `helper-linux-musl` artifact of the `Helper (ubuntu-latest)`
CI job, which a dispatch with `helper` set builds on any pushed branch.

```text
node helper/probes/p3-p6-linux.cjs --hosts <hosts.local.json> --helper <folder>/aicc-helper --out <folder>
```

The hosts are the `linuxKey` and `linuxRockyKey` slots of
`tests/live/hosts.local.json`, read by name inside the script. Of each slot only
the host and the user are read; sign-in is by key only (BatchMode), and the
console shows only the host and the user. A host that does not answer one 8 s
connect is NOT RUN (host off). A refused connection or a name that does not
resolve: NOT RUN, with which. On each host the probe makes a temporary folder,
copies the helper there and checks its SHA-256, then:

- **P3.** Six ssh sessions, each starting a holder with `hold --detach` and
  logging out as its command ends: three with a terminal (`ssh -tt`, the way a
  session's terminal starts it) and three without (`ssh -T`, an exec). 10 s and
  60 s after the last logout, a new connection checks each holder by its pid
  and its own command line. It records each holder's cgroup, logind's
  KillUserProcesses and KillExcludeUsers, and the user's Linger.
- **P6.** One exec reads its own PATH, then the PATH of the user's login shell
  started from it with `-l` (the probe's reading of D8's "through the host's
  login shell"; D8 does not say whether that shell is interactive) and with
  `-il` (recorded only), and what `command -v` finds for claude, codex and
  node in each.

Then it ends each holder (only a process with its own command line), deletes
what it made one name at a time (no recursive delete), and checks that nothing
is left. It removes `/tmp/aicc-<uid>` only if that folder was not there before.

Decision lines (written before measuring):

- **P3 HOLDS** on a host when the holder is alive 60 s after the logout that
  started it in 3 of 3 runs of each form. **DOES NOT HOLD** when a holder is
  gone at 60 s in any run. **CANNOT MEASURE** when a form has fewer than 3
  runs whose holder started, or a check could not be read. Fallback (ADR-030):
  that host kind is labelled "no re-attach" and resumes by conversation id.
- **P6 SAME** on a host when the exec's PATH and the login shell's PATH hold
  the same entries in the same order once repeats are dropped, and claude,
  codex and node each resolve to the same file (or to none) in both.
  **DIFFERS** otherwise, with what differs. Fallback (ADR-030): CLI paths come
  from a login-shell lookup in the probe report.

The record is `p3-p6-result.json` in the output folder, with the home folder
written as `~` and the user name as `<user>`. Exit 0: every host was measured
or not run; 1: a host was not left as found; 2: the probe could not run. The
answers are in ADR-030 after the P12 result ("P3 and P6 result", 2026-11-21):
P3 HOLDS on the Linux host with key sign-in (a host with logind
cleanup on was not measured). P6 is SAME there on the line above, which compares the
exec with `-l`; `claude` was found only by `-il`, so against the user's interactive
login shell, the comparison ADR-029's P6 names, that host differs and the P6 fallback
applies on it. The Rocky Linux 10 host was NOT RUN on 2026-11-21 (its one connect failed;
recorded as host off). Rocky Linux 10: not run; its one 8 s connect failed on 2026-11-22
(host off); owed to beta.15. Rocky Linux 10 was measured on 2026-11-23
(plan 2.1.3-beta.15 C7): P3 HOLDS, alive at 60 s in 3 of 3 runs of each form
(KillUserProcesses no, Linger yes, so a host with cleanup on is still not measured), and
P6 SAME, with the exec, `-l` and `-il` alike and claude found by all three.

# Probes PV1 and PV2: does a review run on the machine a remote session runs on?

The question (the 2.1.3-beta.21 plan, phase 6, 6.2): on a
Linux host reached through the session helper, does Codex's review run there
(PV1), and does the change read there match what this computer would read
(PV2)? Each pass proves a host kind, by architecture: Rocky for Linux x86-64,
the Pi for Linux arm64. Until a build of the app records a PASS for a
machine's architecture, it refuses a codex_review there and says why; nothing
ever falls back to this computer, which would review a different copy of the
change. Both run from one file, `tests/live/remote-review.live.ts`, through the app's
own code (the machine's Check, the host read, the helper's run mode), so what
they prove is what a review there does.

- **PV1.** The machine's Check finds Codex by the login shell's `-il` lookup,
  reads its version (not older than the oldest the app runs) and the models
  its own picker lists there. The helper's run mode starts a program with no
  terminal (`/usr/bin/tty` says so). The review's argv (ADR-031's, from the
  Codex package) runs from one `ssh -T` exec with the prompt on standard input,
  and its JSON events read as a review, with the result line saying it exited 0.
- **PV2.** One fixture repository is made the same on the host and on this
  computer (two commits, an unstaged change, a staged new file, a binary
  file). The host read gives byte for byte what this computer's review-diff.ts
  gives, for mode working, the ranges `HEAD~1..HEAD` and `HEAD~1...HEAD`, and
  mode paths. A change over 512 KB, and named files over it together, are
  refused there, never cut.

The gate is a property of the app build, never a file on the host:
`REMOTE_REVIEW_PROVEN` in `src/main/codex-review-remote.ts` has one entry for
each architecture, null until a PASS is recorded. When both pass on a host
line, the file prints the entry to set (`REMOTE_REVIEW_PROVEN entry to set
... x86_64: Object.freeze({ codex: '<version>', git: '<version>' }),`), the
Codex and git versions they passed with, and keeps it in the readings. The
commit that records the PASS under "Results" below sets that entry: from then
on that build runs a review on any machine of that architecture whose Codex is
not older than the oldest the app runs, and whose git read at its Check (for
a git change); no exact version is matched. Nothing is written on the host.
Then the file runs one codex_review asked from a Claude Code tab through the
session helper, given this run's PASS as its proof, and checks that it ran
there and its footer names the machine. On a host line the tab's program is
the fake CLI and the file sends the call itself, through the session's own
tool server on the host: the model stand-in real Claude Code would ask
listens on the test PC's loopback, which the host cannot reach. In CI the
caller is real Claude Code 2.1.332 (below).

## What you need

1. The `remote-helper-e2e` artifact of the branch under test (its static
   `aicc-helper`, its `manifest.json` and `aicc-fake-cli`), unpacked into a
   folder of its own on the test PC (the Windows test VM).
2. On the host, in the tester login: Codex installed into the login's own
   folder (no sudo), version 0.157.1 as the app tests with, on the PATH an
   interactive login shell sets, and signed in with the test account. git
   on that PATH. Never the owner's production server. On the Pi's shared
   login, a note to its admin through the inbox first, and Codex signed out
   again at the end.
3. Key sign-in to the host from the test PC, with its host key already known.
4. A hosts file: `{ "host": "<address>", "user": "<tester login>", "port": 22,
   "never": ["<host to refuse>"] }`. The run refuses a host on `never` (or on
   `REMOTE_HELPER_NEVER`, separated by commas) and refuses to start when both
   are missing or empty: name the owner's production server there, in your
   own copy only, never in the repository (tests/live/never-hosts.ts).

## Run it

From a checkout of the branch, with its node_modules:

```sh
REMOTE_HELPER_HOSTS=<hosts file> \
REMOTE_HELPER_BIN=<artifact>/aicc-helper \
REMOTE_HELPER_MANIFEST=<artifact>/manifest.json \
REMOTE_HELPER_FAKE_CLI=<artifact>/aicc-fake-cli \
REMOTE_REVIEW_CODEX=real \
REMOTE_HELPER_OUT=<readings folder> \
npx vitest run --config vitest.live.config.ts tests/live/remote-review.live.ts --retry=0
```

In PowerShell, set each variable with `$env:NAME = "value"` first.

## What it does and reports

1. Adds the machine with a device folder of its own (its Check: Codex's path,
   version and model list, and the git version).
2. Shows a review there refused with the reason while its architecture has no
   PASS recorded, and nothing read or run.
3. PV1, then 4. PV2, as above, in a folder of the run's own inside the home
   folder (`~/aicc-pv.<random>`), which it removes at the end.
5. When both passed: the entry to record for the architecture (a host line
   only; a stand-in run proves no Codex), and no file of the probes on the
   host.
6. The review through the tab.

Then the tab ends, the run's folders go and the machine's device folder is
removed. The last lines are `PV1 RESULT: PASS` or `FAIL`, `PV2 RESULT: PASS`
or `FAIL` and, on a host line where both passed, the `REMOTE_REVIEW_PROVEN
entry to set` line; the readings are `remote-review.json` in the readings
folder. Exit 0 only when every step passed.

The readings name what was tested and keep what each step read, among them:

- `commit`: the commit of the checkout the file ran from (`git rev-parse
  HEAD`), or why it did not read; `artifact-helper`: the helper whose file
  was checked against its manifest: the table row's architecture and path,
  the manifest's version and SHA-256 (the file's own SHA-256 matched it),
  and the file's size.
- `record`: the machine's Check record (Codex's path, version and model
  list, the exec's git version). It does not say which lookup found Codex
  (`-il` or the exec's PATH): the Check keeps only the path it chose.
- `build-entry` and `gate-shut`: the build's own entry for the architecture
  and the refusal while none is given.
- `pv1-tty`, `pv1-run`, `pv1-output`: PV1's no-terminal run, the review
  run's result line and the review read from its events.
- `pv2-compared`: for each mode compared, each side's length as before
  (`local`, `host`), then each side's length, bytes and SHA-256
  (`localRead`, `hostRead`) and whether the two are the same bytes
  (`same`); `pv2-paths`: the same for each named file (or that it is
  binary); `pv2-bound`: the exact text of both 512 KB refusals, and the one
  file under the bound read whole. Each is noted before it is checked, so a
  failed run keeps it.
- `proven-entry` and `aicc-folder`: the entry to record and what is in
  `~/.aicc` after the probes; `review` (a host line) or `review-call`,
  `review-result` and `review-process` (CI): the review through the tab.

## Recording a PASS

In one commit: the result under "Results" below (host, architecture, date,
Codex and git versions, both RESULT lines), and the printed entry in
`REMOTE_REVIEW_PROVEN` in place of that architecture's `null`. The unit test
`tests/unit/main/codex-review-remote.test.ts` checks the record's shape.

## Reading the answer

- **PV1 FAIL:** the review is refused on that host with the reason (the Check
  record, the run's result line and Codex's own error are in the readings).
  A sign-in error means Codex is not signed in there.
- **PV2 FAIL:** the host's git reads the change differently from this
  computer's, or the bound did not hold there: the review stays refused on
  that host, with the reason, until it is fixed and the probes pass.

In CI, the `remote-helper-e2e` job runs the same file against its localhost
sshd with `REMOTE_REVIEW_CODEX=stand-in`: a stand-in Codex
(`pv-codex-stand-in.cjs`) on the login PATH, since the review's argv passes
`--ignore-user-config` and so cannot be pointed at a loopback model. The real
Codex is proven by the host lines only. The review there is asked by real
Claude Code 2.1.332, the job's one install (the paste check runs it too,
`REMOTE_REVIEW_CLAUDE`), in a tab on a config folder of the run's own,
answering probe P11's model stand-in (`p11-model-stand-in.cjs`): on the marked
prompt (run `review-tool-1`) the stand-in sends a tool_use of
`mcp__conductor__codex_review` (mode working), Claude Code calls it through
the session's relay, and the stand-in answers the request that carries the
result with fixed text. P11 never sees a Codex review turn here: the stand-in
Codex writes its own fixed review text, part of the one recorded change below.
The check reads, from that result as Claude Code sent it back, that the
footer names the machine (the runner's sshd host), and, from the one record
the stand-in Codex wrote for the ask (the record whose byte count the result
names), that the review started under that sshd by the helper's run mode and
never under the check's own process (the runner's app side).

From 2.1.3-beta.29 (plan section 5.7) the job is a matrix with one leg per
Linux host system. This file has a third mode for a CI leg,
`REMOTE_REVIEW_CODEX=real-ci`: the REAL Codex 0.157.1 the job installed,
meant to answer P11's model stand-in on the runner's loopback. A step after
the device check's verdict puts that Codex on the login PATH where the rc step
put the stand-in, and a step after the review check's verdict, whatever it
was, puts the stand-in back, so the paste check and every later check see
what they see on `linux-x64`. The review's argv still passes
`--ignore-user-config`, so the model is named through the environment: every
Codex run there gets the machine's environment (`hostRunEnv`) plus
`CODEX_HOME`, a Codex home in the run's own host folder signed in before PV1
with a key made up for the run and given to `codex login --with-api-key` on
standard input, and `OPENAI_BASE_URL`, the stand-in's address. PV1 reads that
the turn reached the stand-in and that no stand-in Codex record was written;
step 6 is asked as on a host line (the fake CLI's tab and the file's own call)
and reads that the review's Codex reached the stand-in; step 7 runs real
Claude Code as on `linux-x64`.

A `real-ci` pass on the arm64 leg opens that row's review proof (decided, plan
Q6): it prints the `REMOTE_REVIEW_PROVEN` entry to record, as a host line
does. What it proves: on arm64 Linux, the real Codex 0.157.1 runs the
review's argv through the helper's run mode with no terminal, its turn
reaches a model, its events are read, and PV2's host read matches this
computer's. What it does not prove: a signed-in account's own model
answering a review there. The entry is recorded on that basis, and says so
where it is recorded. If the run cannot be set up (plan fact F12), the leg
runs with `stand-in` as `linux-x64` does, and the arm64 proof stays closed.

That is where it stands. The `linux-arm64` leg's first `real-ci` run (CI run
47323438162, 4 Dec 2026, `ubuntu-24.04-arm`) did not hold F12: Codex 0.157.1,
with `OPENAI_BASE_URL` set to the stand-in, opened its Responses connection to
the vendor's own address (`wss://api.openai.com/v1/responses`), which refused
the made-up key with 401, and PV1's run exited 1; the stand-in saw no request.
Every other check of that leg passed. So the leg runs `stand-in`, the arm64
review proof stays closed, and the mode and the job's swap and restore steps
stay for a later leg.

That run also sent the made-up key to the vendor's own address. The mode's run
environment now sends every address but the loopback to a dead port
(`HTTPS_PROXY`, `HTTP_PROXY` and `ALL_PROXY`, with `NO_PROXY` naming the
loopback), as the keychain readings do, so a connection that honours them
fails instead. Whether the real client's websocket honours them is not shown
(no leg runs the mode): the first leg to turn it on must show, before relying
on it, that a run with them and no stand-in fails to connect rather than
reach the vendor.

The proxy names are upper case only. The environment reaches the host in the
helper's `run` request, and the helper refuses a request that names a variable
twice with the case ignored (`an environment name is given twice (case
ignored)`, exit 1 with nothing started), so a lower-case copy of each would
stop every run and a check that wants a run to fail to connect would pass on
that refusal. The helper starts the program with exactly the request's
environment, so no lower-case name is there to override them.

## Status

Written for 2.1.3-beta.21. The Rocky host line passed on 28 Nov 2026 (see
"Results"), so this build runs a review on a Linux x86-64 machine. The Pi's
line (Linux arm64) has not run yet. 2.1.3-beta.21 is cut without it: the
plan's drop order (s6) moves the Pi lines to 2.1.3-beta.22. Until it passes,
the arm64 entry is null and this build refuses a review on an arm64 machine,
with the reason. It did not run in the 2.1.3-beta.25 probe pack either (1 Dec
2026): the Raspberry Pi arm64 test login did not accept the
Windows 11 test VM's key. Owed: the Pi's admin adds that key to the test login
on the owner's word, and Codex is installed and signed in there.

The CI line's caller is real Claude Code 2.1.332, as plan 6.3's CI line says
(since the 2.1.3-beta.21 aggregate with phase 5 merged: the job's one install
of it, answering P11's model stand-in with its scripted review turn; the
readings are in the header of `tests/live/remote-review.live.ts`). The one
recorded change from that CI line is the stand-in Codex: the plan names real
Codex 0.157.1 against P11, and the review's argv passes
`--ignore-user-config` with a fixed host environment, so a config file cannot
point it at a loopback model. From 2.1.3-beta.29 the `real-ci` mode tries
the environment instead (above); on Codex 0.157.1 that did not reach P11
either (plan fact F12), so both Linux legs keep the stand-in.

## Results

**Linux x86-64: PV1 PASS, PV2 PASS, 28 Nov 2026** (23:53Z, the readings'
time stamp).

- Build: b8d7d593, the 2.1.3-beta.21 aggregate head, with the
  `remote-helper-e2e` artifact of CI run 46202116621 on that commit:
  `aicc-helper` SHA-256
  `acd68ed6662e70b1a19dc323e4150e2657ee364598bf28f697b9e88ec60a49e1`, its
  manifest entry linux-x64 0.1.0.
- Test PC: the Windows test VM (Windows 11 22621.6060, node 24.22.3), a
  checkout of b8d7d593 with `npm ci --ignore-scripts`.
- Host: the Rocky test host (Rocky Linux 10.2, x86_64), with
  `REMOTE_REVIEW_CODEX=real` and Codex signed in there in the tester login.
- Result: 6 of 6 tests passed, exit 0. `PV1 RESULT: PASS`, `PV2 RESULT:
  PASS`, and the printed entry
  `x86_64: Object.freeze({ codex: '0.157.1', git: '2.52.0' }),`, which is
  now `REMOTE_REVIEW_PROVEN.x86_64`. The entry was set in 3210dc08 and this
  Results entry in 28d59ec5, two commits later on fix/b21-pv-record, not in
  the one commit "Recording a PASS" asks for.
- Read there: the Check found Codex 0.157.1 at `~/.local/bin/codex`, with 7
  models in its own list, and git 2.52.0. With the entry null, a review was
  refused with the reason and nothing was read or run. `/usr/bin/tty` said
  `not a tty` (exit 1). The review's argv ran with exit 0 and its events read
  as a review. PV2's lengths were 325 (mode working), 326 (`HEAD~1..HEAD`)
  and 326 (`HEAD~1...HEAD`) on both sides. The review through the fake CLI's
  tab ran there, its footer naming the machine and its own Codex sign-in, and
  this computer started only ssh for it.

Scope: Codex 0.157.1 and git 2.52.0 on that host are both user-local copies
in the tester login's own folder, in `~/.local/bin`. Codex is reached through
that folder on the PATH of the interactive login shell or of the exec (the
Check's `-il` lookup or its fallback to the exec; the readings do not say
which, see below). git is the one the exec's own PATH found:
the Check's `git --version` and PV2's host reads both run on the exec
(`REVIEW_PROBE_READS` and the `reviewread` script in
src/main/remote-helper/scripts.ts), so that PATH reached the same copy. The
git is EL10's git-core 2.52.0 package (`git-core-2.52.0-1.el10`), unpacked
without sudo. A system-installed git was not measured, and neither was a
Codex installed any other way. The entry is a record of this run: a review
there is not held to either version, since no exact version is matched (see
above).

What the readings did not show at the time: the commit and the artifact
tested were recorded by hand, from the run's setup. Which lookup found Codex
was inferred, not read: probe P6 had found Rocky's exec, `-l` and `-il`
lookups the same. From the next run on the file records the commit, the
artifact and PV2's hashes and refusals (see "What it does and reports"); it
still cannot read which lookup found Codex, since the Check keeps only the
path it chose. The Check keeps git's version, not its path: that the exec's
git there is the `~/.local/bin` copy comes from the run's setup, not from the
readings. PV2 kept only the lengths: its byte equality, the mode
paths comparison and both 512 KB refusals were shown by its assertions
passing, not in the readings. After the run, Codex's own folder in the
tester login's home, which the run did not make and so leaves as it is, held
SQLite `-wal` and `-shm` files.

# The 2.1.3-beta.25 probe pack (plan phase 1)

Each script's header holds its question and decision line, committed before it
ran; a fix to a probe's mechanics is a later commit of its own, and the probe ran
again after it. The scripts for the lines still owed (PR3, P14 and P13's keychain
unlock line) are committed the same way and have not run. Each prints its
readings and, last, one line:
`<id> PASS|FAIL|OWED|NOT RUN <reason>`. The results are in ADR-030 (P2, P3 on a
clean-up host, P3 and P6 on macOS, P5, P13, P14, P15) and ADR-032 (PR2, PR3, PR5
and the macOS prompt-list read). Host addresses, user names and passwords are
arguments or standard input, never in a script. An inventory of a CLI on a host
(its `--version`, before a probe) runs with HOME and CODEX_HOME in a scratch
folder: the pack's first inventory, run with the login's own home, left a temp
entry of Codex's start (`tmp/arg0/`) in the Rocky host's `~/.codex`.

| Script | Probe | Where it runs | What it needs and changes |
|---|---|---|---|
| `b25-PR2-codex-data-control.py` | PR2 | On the Linux host (`python3 -I`), as the login user; Codex under a pseudo terminal | Codex at the path given. Its own Wayland data-control stand-in and loopback model stand-in; Codex's home, config and temp folder inside its run folder, which it removes. Stops the user services its run started and clears the failed state of any that failed (Codex keeps the login's `XDG_RUNTIME_DIR`, so D-Bus can start them) |
| `b25-PR3-pi-desktop-stand-in.py` | PR3 (owed, not run) | On the Pi (`python3 -I`), as its test login, from the Windows 11 test VM | The linux-arm64 helper and its SHA-256; an empty base folder. Sends the clip mode only Claude Code's four read shapes, so no display or clipboard is reached; removes its run folder |
| `b25-P14-codex-shared-signin.py` | P14 (owed, not run) | On each of two Linux hosts (`python3 -I`), one phase per call; its verdict phase on the test PC | Codex on each host; one shared auth.json on standard input, which the owner names and allows. A throwaway Codex home per host, removed by its end phase; a FAIL may sign that sign-in out |
| `b25-P5-sudo-askpass.py` | P5 | On the Linux host from `ssh -T`; the sudo password on standard input | sudo. Runs only `id -u` and `true` as root, and `sudo -K` at the end |
| `b25-P2-windows-askpass.ps1` | P2 | On the Windows test machine, in the user's desktop session (a one-shot interactive task), against a password host | The host key line to pin; the password in a file it deletes at once (or on standard input) |
| `b25-P15-windows-console-survival.ps1` | P15 | On the Windows host, one connection per phase: start, check at 10 s, check at 60 s, end | Windows PowerShell 5.1 (it compiles its holder with Add-Type) |
| `b25-P3-cleanup-host.sh` | P3 on a clean-up host | On the test PC (ssh only); root on the host through `sudo -S` | The helper's path on the host and its SHA-256. Turns KillUserProcesses on and linger off for the run and restores both from an exit trap |
| `b25-P3-macos-holder-survival.sh`, `b25-P6-macos-zsh-path.sh` | P3, P6 on macOS | On the test PC (ssh only) | The macOS helper's path on the host and its SHA-256 (P3); P6 only reads |
| `b25-PR5-macos-pasteboard.sh` | PR5 | On the test PC (ssh only); passwordless sudo on the host | Logs the desktop session out for its second half, with auto-login off for that half only, restored from an exit trap |
| `b25-P13-macos-claude-account.sh` | P13 | On the test PC (ssh only) | Claude Code in `~/.local/bin` on the host; never signs in |
| `b25-P13-macos-keychain-unlock.sh` | P13's keychain unlock line (owed, not run) | On the Mac (`zsh`), from `ssh -tt`, then a `check` phase from `ssh -T` | The test user's password, typed at `security unlock-keychain`'s own prompt; adds, reads back and deletes one throwaway keychain item |
| `b25-449-macos-prompt-list.sh` | The macOS prompt list | On the test PC (ssh only); reads only | Its line is owed by design: the prompts show on the Mac's screen |
