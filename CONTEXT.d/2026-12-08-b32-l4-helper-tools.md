## 2026-12-08 -- beta.32 lane L4: the helper's tools mode (planning #535)

Plan v3.3 (D7, D31, D32, D33, D35; section 5's L4 tests). Base c13fb10ef. The owner
approved the beta.32 scope on 2026-12-08 ("Yes") and the build ("Dont worry just get on with
it i trust your judgement"). Two steps, each compiled and tested by one dispatch of the
Helper jobs on the lane's branch before the next: L4.1 the mode with the Linux and macOS
probes, L4.2 the Windows probes. Both runs green at the first attempt.

### What changed

- `helper/src/tools.rs` (new): `aicc-helper tools` prints one line of JSON, version 1: for
  each tool of the system's set (D31) that was found, whether it runs and, where they could
  be read, how many VMs, distributions or containers it has and how many run (D32). The
  fields are fixed and built in the module, so no name from the machine reaches the line.
  Every program starts in one place, `run_bounded`: by a full path only, no shell, standard
  input closed, output bounded (1 MiB), ended at its limit. Each tool on its own thread, all
  within 8 s; 2 s a program, 5 s for the Hyper-V read (D33).
- Probes: Docker (Linux, macOS) and Podman (Linux) at fixed places, then full `PATH`
  entries, listing one state word a line; UTM (macOS) by its app folder and `pgrep`, name
  only; Hyper-V by `System32\vmms.exe` and a Windows PowerShell read (no profile, no
  prompt) of the `vmms` service and `Get-VM`'s count; WSL by the package's `wsl.exe` or the
  optional feature's, two quiet lists; Docker Desktop by its program and its own
  `docker.exe`.
- `helper/src/main.rs`, `lib.rs`: the command and its usage line. `askpass.rs`: `tools` on
  the helper's own command list (main.rs's test holds the usage line to it).
- `helper/Cargo.toml` 0.2.0 (D35); `Cargo.lock`'s own entry with it (every build is
  `--locked`).
- `helper/tests/tools.rs` (new): the mode and the runner live on each Helper runner,
  printing facts F9 and F10 to the job log. `tests/unit/scripts/helper-tools-line.test.ts`
  (new): the Rust field lists, tool ids, sets and bounds held equal to
  `src/shared/machine-tools.ts`.
- `docs/remote/helper-protocol.md`: the command's row in section 4 and "The tools mode".

### Decisions taken inside the lane

- An engine "runs" when its list answers. A refusal that says "permission denied" or
  "access is denied": running, not counted. Any other failure: not running.
- Out of time reads installed, not running, not counted: D33's "not visible" is
  `counted: false`, and the line has no third state for `running`.
- WSL: never the System32 `wsl.exe` alone (without WSL it offers to install). Docker
  Desktop's own two distributions are left out. A line that is not a name is wsl.exe's own
  message, in the user's language, so a list with no name is none; a failure that is not a
  refusal therefore also reads as none.
- Hyper-V: one read, its last line taken, so a module warning before it does not count.
  "Service running, `Get-VM` refused" reads running, not counted.
- Docker Desktop is its own `resources\bin\docker.exe`, never a `docker` on `PATH`: Docker's
  engine on a Windows server is not Docker Desktop.
- Windows' folders come only from a `SystemRoot` or `ProgramFiles` that is a full path from
  a drive, with no quote and no control character.

### Facts F9 and F10 (Helper jobs, step "Test", `cargo test --locked`)

Runs 48052446213 (L4.1, head c32e0ac08) and 48056366020 (L4.2, head eef941a56).

- windows-2025, x86-64: Hyper-V installed and running, 0 VMs, read in 2740 ms. WSL
  installed, 0 distributions, 275 ms. No Docker Desktop.
- windows-11-arm: Hyper-V installed; its read ran out of its 5 s (5001 ms), so it reads not
  running, not counted. No WSL, no Docker Desktop.
- ubuntu-latest, x86-64: Docker running, 0 containers, 101 ms. Podman installed, out of its
  2 s in both runs (2005 ms, 2003 ms): not running, not counted.
- ubuntu-24.04-arm: Docker and Podman running, 0 containers, 72 to 212 ms.
- macos-latest (arm64, and x86-64 under Rosetta): neither UTM nor Docker.
- The live tests take the F9 and F10 readings at the same time, so two cold starts of
  PowerShell or Podman share the runner; the out-of-time readings may overstate one read.

### Security touches for #320 (ADR-009; betas skip the pass, listed for the pre-stable round)

- A5, the tools mode: programs by full path only, from fixed places or full `PATH` entries,
  no shell, standard input closed, time bounds, output bounded; output read as text from an
  unknown program and reduced to counts on the machine; no VM, distribution or container
  name leaves it; no elevation and no prompt; PowerShell by its System32 path with
  `-NoProfile -NonInteractive`, its script fixed in the binary with no double quote and no
  verb that changes a machine. The mode writes no file and opens no connection.
- `askpass.rs`: one more name on the list of the helper's own commands, so `tools` with an
  askpass or sudo token set is the helper's command, not an answer to ssh or sudo.

### Open

- A slow Windows PowerShell start makes a running Hyper-V read "not running" (the arm64
  runner). One way: read the `vmms` state with `System32\sc.exe` within 2 s and keep
  PowerShell for the count only, so a slow count reads running, not counted.
- Podman on the ubuntu-latest image did not answer its first list within 2 s.
- CI's Windows runner signs in as an administrator, so the Hyper-V count without elevation
  is still to be read on the owner's PC after the update (F9).
- The helper threat-model line for the mode (plan section 8) is not in this lane's files.
