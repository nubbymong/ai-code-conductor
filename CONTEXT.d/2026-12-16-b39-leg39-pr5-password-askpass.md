## 2026-12-16 -- LEG39 PR 5: the password NOT-YET shape lifts onto the session helper (beta.39)

Lane LEG39, PR 5 of the legacy removal, on branch `chore/b39-legacy-askpass` (based on
`40e15debb`). The NOT-YET list goes from three keys (`postCommandShell`,
`postCommandOpens`, `password`) to two (`postCommandShell`, `postCommandOpens`).

### What a password sign-in the app cannot run does now

It used to take the usual SSH path, which typed the password itself (the second harness
started nothing). It now starts nothing, and the tab says its state:

- `password` (state No password sign-in, action Edit config, class machine): the app's own
  cause that is left: no helper program on this computer, an app folder with a letter
  outside plain ASCII with no short name and no copy, or no password sign-in plugged in
  (`src/shared/remote-machines.ts:141`, state `:253`).
- `oldSsh` (state Update ssh, action Check, class machine): this computer's ssh is
  older than 8.4 where the older askpass rule cannot run, which is the Windows ssh
  (`src/shared/remote-machines.ts:142`, state `:254`; words `route.ts:415`, step
  `route.ts:505`). A kept tab's note names Check, never End (`route.ts:642`).
- The route is told the kind and never reads the sentence: `RouteInput.oldSsh`
  (`route.ts:332`), given by `passwordSignInOf` from `SshSignIn.sshTooOld`
  (`index.ts:179`, `askpass.ts:246` and `:523`). The update hand-over maps both keys
  to its one `passwordSignIn` reason (`update-handover.ts:60`).

### The three causes, and what each became

1. **Ssh older than 8.4 (macOS and Linux): lifted by the older askpass rule.** An ssh
   before 8.4 ignores `SSH_ASKPASS_REQUIRE`, but runs its askpass program when no
   terminal is attached and `DISPLAY` is set. The lease of such an ssh adds `DISPLAY`
   (`ASKPASS_DISPLAY`, `askpass.ts:147`; set at `:696`) and says `noTerminal`
   (`askpass.ts:206`); `signInSpawnOptions` (`ssh-exec.ts:473`, used at `:774` and `:1091`,
   and by the update flow's ender at `end-left-tmux.ts:191`) then starts that ssh with
   Node's `detached: true`, a session of its own, so it has no controlling terminal even
   when the app was started from one. `-x` stays in the argv, so no X11 is asked for. The
   rule follows the system by default (`AskpassDeps.olderRule`, `askpass.ts:315`).
2. **Ssh older than 8.4 (Windows): not lifted, said.** The Windows ssh waits on its hidden
   console (probe P2), and nothing here probed it, so the ssh's version stays the app's
   problem and the tab says Update ssh with Check. `nodeSshRunner.version` no longer keeps
   a version older than 8.4 (`keptSshVersion`, `ssh-exec.ts:485`, used at `:547`): the next
   Check reads the ssh again, so an updated ssh is seen without restarting the app.
3. **App folder with a letter outside plain ASCII and no short name (Windows): lifted by an
   owner-only copy.** `askpass-copy.ts` puts a copy of the program in this account's
   folder under ProgramData (`aicc-askpass-<12 hex of a hash of the account>`,
   `askpassCopyFolder`, `:48`), made owner-only by the app's own rule before anything is put
   in it (`secureOwnerOnlyFolders`, wired at `remote-machines-handlers.ts:299`, which
   reads the rights back), written whole into a staging file, checked against the SHA-256
   of the program it came from, then moved to `aicc-helper-<12 hex of that SHA-256>.exe`.
   The broker asks for it only after the short name was none (`askpass.ts:554`) and
   checks it before every lease (`askpass.ts:569`, `:667`; the check is `place`,
   `askpass-copy.ts:83`: made again once, never run when it still does not match; the note is
   `ASKPASS_TEXT.copyChanged`, `askpass.ts:348`). A copy of an older build goes when the
   new one is in place.
4. **No password sign-in in this run:** no longer the usual path; it says No password
   sign-in with Edit config.

The saved password reaches nothing new: not a log, not an argument, not an environment
another program can read, not a file. The lease still carries only the program, the
endpoint, the token and (older ssh) the `DISPLAY` value; the password is released over
the endpoint, once, at ssh's own prompt (tests: `askpass.test.ts` "nothing secret goes in
the lease").

### The probe (done first, in CI)

`scripts/ci/askpass-older-ssh-probe.sh`, job `askpass-older-ssh` in `ci.yml`, only on a
dispatch that names `remote_helper_e2e`, never required, read-only permissions, pinned
actions. It runs a password-only sshd on 127.0.0.1 with a throwaway account and a docker
image of OpenSSH 8.2 (`ubuntu:20.04`), with a shell askpass that answers only ssh's own
`password:` prompt. First dispatch (run 49934342541, head `cd71cf297`): case A (ssh is
8.2), B (no terminal, `DISPLAY` set: the askpass ran exactly once and signed in), C (no
`DISPLAY`: no askpass), D (a terminal attached: no askpass) passed; case E (does Node's
`detached: true` drop the controlling terminal) printed nothing for the detached child
because dash ends a shell whose redirection of the special builtin `:` fails, which was
the probe's bug, fixed in `4d4769634` (a regular builtin in a group; the cleanup reads
what sshd made as root). The final dispatch (below) runs the fixed probe again.

### The question 4 default taken

Probe in CI and use the rule if it holds: the rule held on 8.2 (cases A to D), so it is
used, off Windows. The fallback (Update ssh with Check everywhere, with a known issue
naming OpenSSH 8.4) stays only where the rule cannot run: the Windows ssh.

### Designs dropped

- Reusing `installHelperCopy` for the copy: it sets this run's checked-copy global
  (`checkedHelperCopySync`, which the quit uses), which a second copy would clobber; the
  copy here is about twenty lines of its own over the same `copyMatches` and
  `sha256File`.
- Bespoke ACL code for the folder: the app's own rule (read back by SID) is reused.
- A source build of an old OpenSSH for the probe: a container with the distribution's 8.2
  is the same ssh with less to maintain.
- A per-key version test for `oldSsh` from the sentence: the route is told the kind.

### Tests, red then green (one test = the commit it went red, the commit it went green)

- Route table (`password` starts nothing, `oldSsh` says Update ssh, a kept tab says
  Check, a key tab is not asked): red `6f995760c`, green `a841ad9db`
  (`route-password`, `route-states`, `route-tmux`, `saved-shape-map`, `config-types`,
  `route-post-connect-cli`).
- The start tests that pinned the old path: red `0a086f4ff` (`pty-manager-route`) and
  `5226c7bd6` (`route-helper-only`, `route-plain-terminal`, `usual-path-note`,
  the second harness's partner-terminal start test), green `a841ad9db`. These pins were found by running the
  broader set against the green code, then made red against the old source (stashed) before
  being committed.
- The older rule (`askpass.test.ts`), the detached start (`ssh-exec-password.test.ts`
  exec and bridge, `end-left-tmux.test.ts`), the version re-read (`ssh-version-kept.test.ts`)
  and the copy (`askpass-copy.test.ts`, the broker's copy block, the handlers wiring):
  red `fb001007b`, green `ba114b7df`.
- The repo-wide guards: `main-spawn-console-audit.test.ts` (a detached spawn with piped
  output) and `app-platform-rules.test.ts` (a line that asks which system the app runs
  on) went red at `ba114b7df`, as they should, and green at `e56883f97`: each lists the
  new line by name with why it stays (the detached start only for a lease that says no
  terminal, which the broker gives off Windows alone; the rule's default is off on
  Windows). The spawn audit's one exception became a list of two, each still narrow and
  live. Their test titles are unchanged.
- The first dispatch on this branch (run 49940292282, head `200e566e5`) went red on
  three Windows files this lane's local runs had not shown (the guards runner prints
  only the tail of each batch, which hid them): `app-knowledge.test.ts` ("leaks no
  absolute or personal paths": the known issue named a Windows folder, now it does not),
  `app-knowledge-password-sign-in.test.ts` (pins the old known-issue, user-guide and
  not-yet wording: now the new wording, and a check that the old "keeps the usual SSH
  path where the app cannot do that" sentence is gone), and
  `remote-os-windows-machine.test.ts`, whose fixture was a saved password with no
  sign-in plugged in, so the usual path it tests came from the `password` shape. It
  now gets the usual path from a post-connect command that opens a shell (a Windows
  machine, `cmd /k`) and, in its control, a Linux machine whose login shell is not
  known to be of the sh family; both machine records now carry a passed Check and
  this build's helper, which the route reads before a post-connect command. Fixed in
  the commit after the push; the second dispatch is the one recorded for the lane.
- The existing Windows-rule tests now switch the older rule off by name (`olderRule:
  false`), so they hold on every host, not only on the host that happened to be Windows.
- Mutants this suite fails: run the copy with no SHA-256 check (`askpass-copy.test.ts` "a
  changed copy", "is not run when it does not match"; `askpass.test.ts` "is checked before
  each lease"), and send a lifted shape to the old path (every row of the route table and
  `pty-manager-route.test.ts` "where it cannot: nothing starts").
- The real owner-only rights of a folder the rule made are read by
  `owner-only-folders-real.test.ts` (it runs in CI and on the VM, never on the owner's
  workstation); this lane's tests inject the rule's answer, so no test here creates a folder
  under ProgramData.

### Surfaces

Done: `src/renderer/changelog.ts` and `CHANGELOG.md` (a feature entry and a warning),
`src/shared/app-knowledge.ts` (the feature text and the known issue, now naming the
two states and their workarounds), `src/shared/remote-machines.ts` (the "Not through the
helper yet" point, which the Settings text and How remote tabs work show), `docs/USER_GUIDE.md`, `docs/remote/helper-protocol.md`
section 3, `tests/live/remote-password.live.ts` header. Need nothing: the tips library (the
state is on the tab, not a feature to discover), the guided tour and Feature Guide cards,
README.

### ADR-009 note

This PR touches security-sensitive paths: the remote launch construction (how ssh is
started with its sign-in variables: `signInSpawnOptions`, `detached`), and credential
code (the askpass broker, an owner-only copy of the program ssh runs, the older askpass
rule's `DISPLAY`). Betas skip the adversarial pass; this note lists what a reviewer should
attack: the gap between the SHA-256 check and ssh's own start (closed only by the folder's
owner-only rights), the folder's owner-only rule (read back, never trusted), that `DISPLAY`
is set only for an ssh older than 8.4 and ssh is started with `-x`, and that a detached ssh
outlives an app that ends abnormally (its stdin pipe closing ends an exec; a bridge ends
with its holder's connection).

### Left for later PRs, and open points

- On this workstation `installer-branding-guard.test.ts` (the app-builder-lib pin reads
  26.15.3 from the shared node_modules, the file pins 26.18.0) and `home-guard.test.ts`
  (".. from an allowed folder": its canary path joins a drive letter onto the scratch
  folder) fail on their own, with nothing of this lane's in what they read; a few timing
  tests (take-over, replay queries, the Tokenomics sweep) fail only under the guard run's
  load and pass alone. CI runs them in its own environment.

- Left for PR 2 (`postCommandShell`) and PR 4 (`postCommandOpens`): their NOT-YET shapes,
  the usual path that serves them, and the deletion of that path (PR 6) once the list is
  empty. `REMOTE_NOT_YET` is two keys; this PR touches neither.
- Not probed: a Windows ssh older than 8.4 (it is the Update ssh state, not a lift), and
  an OpenSSH before 8.2 (the rule is old and the probe held on 8.2; 7.x is not run).
- The copy is made once per run: a copy that failed (the owner-only rule timed out, say)
  is not tried again until the app restarts, as a short name that was none is not either.
