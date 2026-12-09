## 2026-12-08 -- beta.32 lane L4: the helper's tools mode (planning #535)

Plan v3.3 (D7, D31, D32, D33, D35; section 5's L4 tests). Base c13fb10ef. The owner
approved the beta.32 scope on 2026-12-08 ("Yes") and the build ("Dont worry just get on with
it i trust your judgement"). Two steps, each compiled and tested by one dispatch of the
Helper jobs on the lane's branch before the next: L4.1 the mode with the Linux and macOS
probes, L4.2 the Windows probes. Both runs green at the first attempt. Then one review
round (an independent review, every finding fixed in new commits, one more dispatch).

### What changed

- `helper/src/tools.rs` (new): `aicc-helper tools` prints one line of JSON, version 1: for
  each tool of the system's set (D31) that was found, whether it runs and, where they could
  be read, how many VMs, distributions or containers it has and how many run (D32). The
  fields are fixed and built in the module, so no name from the machine reaches the line.
  Every program starts in one place, `run_bounded`, by `probe_command`: by a full path
  only, no shell, standard input closed, without `CLEARED_VARS`, output bounded (1 MiB),
  ended at its limit and waited for. Each tool on its own thread; each probe 2 s, the
  Hyper-V probe 5 s, the mode 8 s (D33).
- Probes: Docker (Linux, macOS) and Podman (Linux) at fixed places, then full `PATH`
  entries, listing one state word a line; Docker at a local endpoint only, given with
  `--host`; UTM (macOS) by its app folder and `pgrep`, name only; Hyper-V by
  `System32\vmms.exe`, its state by `System32\sc.exe query vmms` and its count by a Windows
  PowerShell read (no profile, no prompt) of `Get-VM`; WSL by the package's `wsl.exe` or
  the optional feature's, two quiet lists; Docker Desktop by its program and its own
  `docker.exe`.
- `helper/src/main.rs`, `lib.rs`: the command and its usage line. `askpass.rs`: `tools` on
  the helper's own command list (main.rs's test holds the usage line to it).
- `helper/Cargo.toml` 0.2.0 (D35); `Cargo.lock`'s own entry with it (every build is
  `--locked`).
- `helper/tests/tools.rs` (new): the mode and the runner live on each Helper runner, one
  test at a time, printing facts F9 and F10 to the job log.
  `tests/unit/scripts/helper-tools-line.test.ts` (new): the Rust field lists, tool ids, sets
  and bounds held equal to `src/shared/machine-tools.ts`.
- `docs/remote/helper-protocol.md`: the command's row in section 4 and "The tools mode".

### Decisions taken inside the lane

- An engine "runs" when its list answers. A refusal that says "permission denied" or
  "access is denied": running, not counted. Any other failure: not running.
- `running` false means "not seen running": with `counted` false it is either a tool seen
  stopped or one the probe could not read. The line has no third state (L0's contract), so
  each probe reads its own out-of-time case: Hyper-V's slow count, running, not counted;
  Podman's slow list, running, not counted; Docker's slow list, not running (a stopped or
  starting engine can hang its tool, #535).
- WSL: never the System32 `wsl.exe` alone (without WSL it offers to install). Docker
  Desktop's own two distributions are left out. A quiet list is counted only when it ended
  with 0 and every line is a name: WSL's own source prints its "none" messages only
  without `--quiet`, so a quiet list with no distribution is empty and ends with 0. Any
  other end is not counted.
- Hyper-V: sc.exe's state by its number (its labels may be in the user's language): 1060
  no entry; stopped, not running and no PowerShell started; running, PowerShell counts.
  sc.exe and PowerShell share the probe's 5 s. With no state from sc.exe, the read's own
  state is taken; where sc.exe says running, a later `stopped` from the read wins. sc.exe
  rather than the service API: the helper's `windows-sys` features are fixed outside this
  lane.
- Docker's endpoint is read as its tool reads it (`DOCKER_HOST`, `DOCKER_CONTEXT`, the
  config's `currentContext` by its record, the system's own socket or pipe) and listed only
  when it is a socket by its full path or a pipe of this machine. On Linux, where
  `docker.socket` is installed, the rootful socket is listed only when the engine's pidfile
  is there, so the probe never starts a stopped engine.
- Docker Desktop is its own `resources\bin\docker.exe`, never a `docker` on `PATH`: Docker's
  engine on a Windows server is not Docker Desktop.
- Windows' folders come only from a `SystemRoot`, `ProgramFiles` or `USERPROFILE` that is a
  full path from a drive, with no quote and no control character.

### Review round

Every finding fixed, in new commits on the lane's branch, with one more dispatch.

- Out of time no longer reads as stopped where the tool can say otherwise: Hyper-V's state
  from sc.exe, Podman's slow list running. The recorded five-case tests hold each fixed
  tool's out-of-time reading apart from its stopped one; Docker's stays not running, and
  says why.
- WSL counts none only for the quiet lists' own "none" (empty, exit 0); a message, a
  failure or a refusal ending otherwise is not counted (fixtures for each).
- The probes' programs start without `DOCKER_HOST`, `DOCKER_CONTEXT`, `CONTAINER_HOST`,
  `CONTAINER_CONNECTION`, `SSH_ASKPASS` and `SSH_ASKPASS_REQUIRE`; Docker is listed at a
  local endpoint only, and never where `docker.socket` would start a stopped engine.
- The live tests run one at a time, and assert the tools each runner image holds by its
  `ImageOS` (presence only): Hyper-V and WSL on win25, Docker and Podman on the arm64
  Ubuntu 24 image, Docker on the x86-64 Ubuntu one (counted, and its contexts read).
- A probe's programs share one time; a program ended at its limit is waited for (no zombie,
  a live test on Linux); one started with no time left is "not started". The bounds stated
  then were 0.25 s and 8.25 s; the second round below has the true ones.
- The A5 note below names what the programs keep themselves.

### Second review round (an independent recheck, six findings, all fixed)

New commits on top of the first round; one more dispatch of the Helper jobs on the tip.

- Podman's wrapper (MINOR). On a Linux host with the podman-docker package, `docker` is
  Podman's script (`exec /usr/bin/podman "$@"`). The probe took it for Docker, and the
  `--host` it gives Docker's tool makes Podman take a remote connection: not running, or
  not counted, or, as root with the socket on, root's containers counted as Docker. Now a
  `docker` that is a script (starts with `#!`, read up to 4096 bytes through
  `Machine::read_file`) naming `podman` is passed over on Linux (`podman_wrapper`); the next
  `docker` is taken, and with none there is no Docker entry, Podman having its own. Docker's
  own tool is a program of megabytes and reads as no script. Recorded cases: the package's
  text alone (no entry, nothing runs), beside Podman (one entry, not two), before a real
  Docker, on `PATH`, a script of another kind, text with no `#!`, a script past the bound,
  and macOS unchanged. A live test reads the real files on each Linux runner (the package's
  text, another script, text, the helper's own program, a missing file). Installing
  podman-docker on a runner was not done: it can replace the runner's own Docker tool that
  the lane's Docker live tests need.
- Podman's config-file route (MINOR). `[engine] remote = true` in `containers.conf` (or a
  file `CONTAINERS_CONF` names) sent `podman ps` through its default connection, and another
  machine's containers were counted as this one's. Podman now runs as
  `podman --remote=false ps ...` (`PODMAN_ARGS`); the protocol sentence and the A5
  connections note say so. Podman 1.x (end of life) does not know the flag and reads not
  running. Recorded case: the arguments are exactly those, and a machine that answers the
  plain list only is never asked it. A live test runs the same arguments on each GitHub
  Linux runner that holds Podman (exit 0) and checks the mode reads it as running.
- Hyper-V's two readings (NIT). Said and held by tests: where sc.exe says running, a later
  `stopped` from the PowerShell read wins (the service stopped between the two): not
  running, not counted; its `absent`, or no answer, leaves running, not counted. Comment,
  module doc and protocol bullet say it; both cases are in the recorded test.
- The mode's true bound (NIT). The limit is noticed up to one poll (10 ms) late and waiting
  for the program to end is in polls too: a probe within its time, 0.25 s and two polls
  (0.27 s), the mode within `MODE_LIMIT` and that, 8.27 s, about 8.3 s. That bound is of the
  programs the mode starts; its file checks (stat of each `PATH` entry and of the home
  folder, Docker's config and context reads, and the first 4096 bytes of a found `docker`
  on Linux) have no time limit, so a hard-mounted home that
  stops answering can hold the mode past it, and the reader (lane L5) sets its timeout with
  margin. Protocol section, module doc and the function docs agree.
- This fragment (NITs): F9 and F10 below are from the first round's final run, and the Podman
  line that run disproves is gone from Open.
- Pins: `tests/unit/scripts/helper-tools-line.test.ts` holds each rule in the code, the
  protocol section and (by name) the tests, and the stated bound against the constants; 22
  mutants (each pin red without its words) were run on this PC. The Rust recorded and live
  tests run only in the Helper jobs: there is no Rust toolchain on this PC, so no mutant of a
  Rust test was run here.

### Facts F9 and F10 (Helper jobs, step "Test", `cargo test --locked`)

Run 48069449139 (head 8dca567a4, the first round's final run, each live test alone). Earlier
runs 48052446213 and 48056366020 (before that round) ran two live tests side by side and read
the slow starts below as out of time.

- windows-2025, x86-64: Hyper-V installed and running, 0 VMs, counted, 2089 ms; sc.exe read
  the service state in 22 ms (4 RUNNING). WSL installed, 0 distributions, counted, 109 ms;
  both quiet lists ended with 0 and 0 bytes (42 ms each), which is how WSL reports none. No
  Docker Desktop. The mode took 647 ms.
- windows-11-arm: Hyper-V installed; sc.exe read running in 22 ms, but the PowerShell read
  ran out of its 5 s (5026 ms), so the entry reads running, not counted (the mode took 5038
  ms). That module load can exceed 5 s there, and then reads Not visible; kept as decided. No
  WSL, no Docker Desktop.
- ubuntu-latest, x86-64 (image ubuntu26): Docker running, 0 containers, counted, 20 ms. Podman
  running, 0 containers, counted, 30 ms. The mode took 31 ms; Docker's contexts read (this
  machine's counted, another's not).
- ubuntu-24.04-arm: Docker 92 ms and Podman 101 ms, both running, 0 containers, counted. The
  mode took 42 ms.
- macos-latest (arm64, and x86-64): neither UTM nor Docker, `"tools":[]`, 5 ms and 28 ms.

### Security touches for #320 (ADR-009; betas skip the pass, listed for the pre-stable round)

- A5, the tools mode: programs by full path only, from fixed places or full `PATH` entries,
  no shell, standard input closed, `CLEARED_VARS` removed from their environment, time
  bounds, output bounded; output read as text from an unknown program and reduced to
  counts on the machine; no VM, distribution or container name leaves it; no elevation and
  no prompt; PowerShell by its System32 path with `-NoProfile -NonInteractive`, its script
  fixed in the binary with no double quote and no verb that changes a machine; sc.exe by
  its System32 path, `query` only.
- A5, files read: Docker's config file (`currentContext` only; the file may also hold
  registry credentials, and nothing else is taken from it) and its context records
  (`Name` and the docker endpoint only), each bounded, a regular file only. On Linux, the
  first 4096 bytes of a found `docker` file are read to tell Podman's wrapper script from
  Docker's own program (a regular file only, nothing copied or sent).
- A5, connections: Docker's tool connects only to a socket or pipe of this machine, never
  to rootful Docker's socket where that would start a stopped engine. Podman's tool is run
  with `--remote=false` and without `CONTAINER_HOST` and `CONTAINER_CONNECTION`, so neither
  the environment nor a `containers.conf` (`[engine] remote = true`, or one `CONTAINERS_CONF`
  names) sends its list through a connection to another machine. A `docker` that is
  Podman's wrapper is never run as Docker with `--host`, which would switch Podman to a
  remote connection.
- A5, writes: the helper itself writes no file and opens no connection. The programs it
  starts keep their own state: Podman makes its runtime folders on first use, Windows
  PowerShell writes its module cache, and wsl.exe may start the WSL service (never a
  distribution).
- `askpass.rs`: one more name on the list of the helper's own commands, so `tools` with an
  askpass or sudo token set is the helper's command, not an answer to ssh or sudo.

### Open

- L0's contract has no unknown state for `running`: lanes L5 and L6 word a not-counted
  entry as "Not visible", never as stopped.
- The Hyper-V module on windows-11-arm can exceed its 5 s and then reads running, not
  counted, which is Not visible; kept as decided (F9).
- A `docker` that is a symlink to Podman's own program (NixOS's `dockerCompat` makes one)
  reads as a program, not as the wrapper script, so it is still taken for Docker. The
  podman-docker package's script, which Rocky, RHEL and Fedora install, is the case fixed.
- The `--remote=false` flag and the wrapper check were proven on this PC only by pins on the
  code's and the protocol's words. CI run 48077318343 (workflow_dispatch on the lane's tip
  833d4b79b, all six Helper jobs green) proved the rest: on ubuntu-latest x86-64 and
  ubuntu-24.04-arm the unit tests of both passed, the runner's own `podman --remote=false`
  listed with exit 0 (41 ms and 30 ms), and the wrapper test told the podman-docker
  package's script from another script, text, a program and none. (2.1.3-beta.32 lane L10:
  this bullet said "are first proven by the Helper jobs on the tip"; it now names the run.)
- CI's Windows runner signs in as an administrator, so the Hyper-V count without elevation
  is still to be read on the owner's PC after the update (F9).
- The helper threat-model line for the mode (plan section 8) is not in this lane's files.
