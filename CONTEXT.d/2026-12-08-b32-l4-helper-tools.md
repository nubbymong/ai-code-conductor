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
  state is taken. sc.exe rather than the service API: the helper's `windows-sys` features
  are fixed outside this lane.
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
  are the true ones: a probe within its time and 0.25 s, the mode within 8.25 s.
- The A5 note below names what the programs keep themselves.

### Facts F9 and F10 (Helper jobs, step "Test", `cargo test --locked`)

Runs 48052446213 (L4.1, head c32e0ac08) and 48056366020 (L4.2, head eef941a56), before the
review round.

- windows-2025, x86-64: Hyper-V installed and running, 0 VMs, read in 2740 ms. WSL
  installed, 0 distributions, 275 ms (read by the rule before the review round, which also
  took a failure as none). No Docker Desktop.
- windows-11-arm: Hyper-V installed; its read ran out of its 5 s (5001 ms), so it read not
  running, not counted. No WSL, no Docker Desktop.
- ubuntu-latest, x86-64: Docker running, 0 containers, 101 ms. Podman installed, out of its
  2 s in both runs (2005 ms, 2003 ms).
- ubuntu-24.04-arm: Docker and Podman running, 0 containers, 72 to 212 ms.
- macos-latest (arm64, and x86-64 under Rosetta): neither UTM nor Docker.
- Those live tests ran side by side, so two cold starts of PowerShell or Podman shared the
  runner; the review round's run reads them one at a time.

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
  (`Name` and the docker endpoint only), each bounded, a regular file only.
- A5, connections: Docker's tool connects only to a socket or pipe of this machine, never
  to rootful Docker's socket where that would start a stopped engine.
- A5, writes: the helper itself writes no file and opens no connection. The programs it
  starts keep their own state: Podman makes its runtime folders on first use, Windows
  PowerShell writes its module cache, and wsl.exe may start the WSL service (never a
  distribution).
- `askpass.rs`: one more name on the list of the helper's own commands, so `tools` with an
  askpass or sudo token set is the helper's command, not an answer to ssh or sudo.

### Open

- L0's contract has no unknown state for `running`: lanes L5 and L6 word a not-counted
  entry as "Not visible", never as stopped.
- Podman on the ubuntu-latest image did not answer its first list within 2 s; it now reads
  running, not counted.
- CI's Windows runner signs in as an administrator, so the Hyper-V count without elevation
  is still to be read on the owner's PC after the update (F9).
- The helper threat-model line for the mode (plan section 8) is not in this lane's files.
