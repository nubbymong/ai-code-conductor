## 2026-12-16 -- LEG39 PR 5: the password NOT-YET shape lifts onto the session helper (beta.39)

Lane LEG39, PR 5 of the legacy removal, on branch `chore/b39-legacy-askpass` (based on
`40e15debb`). The NOT-YET list goes from three keys (`postCommandShell`,
`postCommandOpens`, `password`) to two (`postCommandShell`, `postCommandOpens`) on this lane's own
base; round 2 merged the aggregate, which holds PR 2 (`postCommandShell`), so at that merged tip it
went from two (`password`, `postCommandOpens`) to ONE: `postCommandOpens`. Round 3 merged the
aggregate again, which now holds PR 4 (`postCommandOpens`): at the merged tip the list is EMPTY (the last
section below). Citations in this fragment are by name, not by line.

### What a password sign-in the app cannot run does now

It used to take the usual SSH path, which typed the password itself (the second harness
started nothing). It now starts nothing, and the tab says its state:

- `password` (state No password sign-in, action Edit config, class machine): the app's own
  cause that is left: no helper program on this computer, an app folder with a letter
  outside plain ASCII with no short name and no copy, or no password sign-in plugged in
  (`REMOTE_ROUTE_REASONS.password` and `REMOTE_ROUTE_STATES.password`, `src/shared/remote-machines.ts`).
- `oldSsh` (state Update ssh, action Check, class machine): this computer's ssh is
  older than 8.4 where the older askpass rule is not used, which is the Windows ssh,
  where the rule was not probed (accepted for beta.39, below)
  (`REMOTE_ROUTE_REASONS.oldSsh` and `REMOTE_ROUTE_STATES.oldSsh`; its words in `ROUTE_WHY` and its
  step in `HELPER_ONLY_STEP`, `route.ts`). A kept tab's note names Check, never End (`routeNoteOfStartedTab`).
- The route is told the kind and never reads the sentence: `RouteInput.oldSsh`
  (`route.ts`), given by `passwordSignInOf` from `SshSignIn.sshTooOld`
  (`remote-helper/index.ts`, and `askpass.ts`'s `oldSsh` and `appProblem`). The update hand-over maps both keys
  to its one `passwordSignIn` reason (`update-handover.ts`).

### The three causes, and what each became

1. **Ssh older than 8.4 (macOS and Linux): lifted by the older askpass rule.** An ssh
   before 8.4 ignores `SSH_ASKPASS_REQUIRE`, but runs its askpass program when no
   terminal is attached and `DISPLAY` is set. The lease of such an ssh adds `DISPLAY`
   (`ASKPASS_DISPLAY`, `askpass.ts`) and says `noTerminal`
   (`askpass.ts`); `signInSpawnOptions` (`ssh-exec.ts`, used by the exec and the bridge,
   and by the update flow's ender in `end-left-tmux.ts`) then starts that ssh with
   Node's `detached: true`, a session of its own, so it has no controlling terminal even
   when the app was started from one. `-x` stays in the argv, so no X11 is asked for. The
   rule follows the system by default (`AskpassDeps.olderRule`, `askpass.ts`).
2. **Ssh older than 8.4 (Windows): not lifted, said.** A Windows ssh older than 8.4 was
   not probed, so its version stays the app's problem and the tab says Update ssh with
   Check. (Probe P2 does not say otherwise: it ran a 9.5 ssh with a hidden console, no
   `DISPLAY` and no `SSH_ASKPASS_REQUIRE`, and that ssh waited on the console. It did not
   try the older rule's own conditions, `DISPLAY` set and no console at all, which Node's
   detached start gives a child on Windows as DETACHED_PROCESS, and whose hazard with piped
   output `main-spawn-console-audit.test.ts` names.) `nodeSshRunner.version` does not keep
   a version older than 8.4 where the older rule is off (`keptSshVersion`, `ssh-exec.ts`):
   the next Check reads the ssh again, so an updated ssh is seen without restarting the app.
   The app runs the first `ssh.exe` PATH names, which the step, the known issue and the
   user guide now say.
3. **App folder with a letter outside plain ASCII and no short name (Windows): lifted by an
   owner-only copy.** `askpass-copy.ts` puts a copy of the program in this account's
   folder under ProgramData (`aicc-askpass-<12 hex of a hash of the account>`,
   `askpassCopyFolder`), made owner-only by the app's own rule before anything is put
   in it (`secureScriptFoldersRule`, the app's rule for folders of programs, wired at
   `remote-machines-handlers.ts`: it reads the rights back and also what is directly
   inside the folder), written whole into a staging file, checked against the SHA-256
   of the program it came from, then moved to `aicc-helper-<12 hex of that SHA-256>.exe`.
   The broker asks for it only after the short name was none (`look`, `askpass.ts`) and
   checks it before every lease (`lease`, `askpass.ts`; the check is `place`,
   `askpass-copy.ts`: made again once, never run when it still does not match; the note is
   `ASKPASS_TEXT.copyChanged`, `askpass.ts`). A copy of an older build goes when the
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
used, off Windows. The fallback (Update ssh with Check, with a known issue
naming OpenSSH 8.4) stays only where the rule is not used: the Windows ssh, where it was
not probed (accepted for beta.39, below).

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
Round 3 corrects this: the user-facing words that said a shape keeps the usual SSH path are swept (the last section).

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

- Left for PR 6: the deletion of the usual path and the code that serves it (the SSH branch of
  `pty-manager.ts`, `usualPath` in `remote-helper/index.ts`, `REMOTE_USUAL_PATH_STATE`, the `today`
  class, `todayTabs`, `restoredTabs`, `lastPath`), now that `REMOTE_NOT_YET` is empty (round 3). PR 2
  (`postCommandShell`) and PR 4 (`postCommandOpens`) are in the aggregate this branch merged.
- Not probed: a Windows ssh older than 8.4 (it is the Update ssh state, not a lift; accepted
  for beta.39, and a probe is on the beta.40 list, before stable: the round 2 section below;
  one that holds the rule there turns it on in one place, `AskpassDeps.olderRule`), and an
  OpenSSH before 8.2 (the rule is old and the probe held on 8.2; 7.x is not run).
- The move plan of the update flow (`move-plan.ts`) reads Add's list as it stands at the
  update; it does not read the ssh again, as the Machines page now does.

### Fix round after the independent review (eight findings, one round)

An independent review of the build found two major findings and six smaller ones. Each is
fixed or answered here; the red tests were committed before their fixes.

1. **A password tab started while the program's lookup runs was told No password sign-in
   (major).** `appProblem()` answered the folder's name while the short-name and copy lookup
   ran (seconds at each app start: cmd.exe, a SHA-256 read, the owner-only rule's
   PowerShell, the copy), and `passwordSignInOf` is synchronous, so a tab restored or
   opened in that window started nothing and said Edit config, though a Restart was all it
   needed. At the base this window was harmless: `password` was NOT-YET and took the
   usual path. Now nothing is reported while a lookup runs (an ssh version not read yet is
   already not counted), the folder's name is said only once a lookup ended with none, and
   `lease()` starts the lookup itself where nobody has and waits for it, then judges again,
   so a lookup that ends with none still ends in key sign-in with its note (`askpass.ts`
   `appProblem`, `look`, `lease`). Tests: `askpass.test.ts` "an askpass program whose lookup is
   still running", `pty-manager-route.test.ts` "a tab started while the askpass program's
   lookup still runs goes through the helper" (a real broker; red against the old source);
   the six tests that pinned the folder's name before the lookup ended now say it after.
2. **The Windows fallback was credited to a probe that did not measure it (major).** Taken
   the reviewer's second remedy: the fallback stays, and every sentence that credited
   probe P2 with the older rule's failure on Windows now says no Windows ssh older than 8.4
   was probed and what P2 did measure (`askpass.ts` header and two comments, the protocol's
   section 3, the platform test's comments, this fragment). A pin
   (`app-platform-rules.test.ts`) fails if the credit comes back and holds that the broker
   and the protocol say "not probed". A Windows probe was NOT added: it needs a pinned,
   hash-checked Win32-OpenSSH 8.1 client and a password sshd on a Windows runner, built
   without any way to run it before its one dispatch. It is an open point for the
   orchestrator (below): accept the fallback for beta.39, or give it a lane.
3. **The copy's folder got the folder-only rule (minor).** ProgramData lets every local
   account create files in a new folder under it, and the rights were written after the folder
   was made, by the rule that never judges what is already inside. The folder now goes
   through `secureScriptFoldersRule` (inside true): an entry another account made first is
   made this account's and put right, or the folder is refused. The `askpass-copy.ts` header
   no longer claims the rights alone keep every other account out. Test:
   `remote-machines-password-handlers.test.ts` (the rule asked is the inside rule; the
   folder-only rule is never asked for the copy's folder).
4. **A copy that failed was final for the run (minor).** It is tried again at the first ask
   after `ASKPASS_COPY_RETRY_MS` (30 s), or at once at a press of Check or Add (`retry()`),
   one try at a time (round 2: the first ask of a tab, `problem()`, starts the timed retry; a
   lease never does). A short name found, or a run with no way to make a copy, is still
   final. Tests: `askpass.test.ts` "an owner-only copy that failed once" (first try fails,
   second succeeds; fails again waits again; Check at once).
5. **Update ssh could lead nowhere (minor).** The step, the known issue and the user guide
   now say the app runs the first `ssh.exe` PATH names, so a newer one beside Windows' own
   is seen only when its folder comes first. Not done: naming the path of the ssh that was
   read in the reason; the broker that holds the version does not know the path, and
   threading one in would add a dependency for a sentence the step now carries.
6. **An updated ssh was not seen for a machine not added yet (minor).** Where the ssh's
   version is the only thing that stops a password config (`SshSignIn.sshTooOld`),
   `RemoteMachines.refreshSshVersion()` reads the ssh again and hands it to the sign-in
   (`noteVersion`); `prepare()` calls it first and so does the Machines state, before the
   Add list is built. Nothing is read where the ssh is not the problem. Tests:
   `route-password.test.ts` (reads of 8.1 then 9.5), `remote-machines-handlers.test.ts`.
7. **An old ssh the older rule signs in with was never kept (minor).** Off Windows an ssh
   older than 8.4 signs in now, but its version was still forgotten after every read, so
   each ssh the app starts began with an `ssh -V`. `keptSshVersion` takes the rule
   (`SshSignIn.olderRule`, one source with the broker) and forgets an old version only
   where the rule is off; its comment no longer says the app cannot sign in with it. Tests:
   `ssh-version-kept.test.ts`.
8. **Comments that described the old behaviour (nit).** `askpass.ts` (two places, and the
   duplicated comment on `short`), `index.ts` and `route.ts` now say the tab starts
   nothing and shows its state.

ADR-009 note, added by this round: finding 3 changes credential code (the rule that makes
the copy's folder owner-only, now the inside rule); finding 1 changes when a password
sign-in may start (a lease waits for the lookup and judges again, so a copy that does not
exist is still never run and no saved password goes to an ssh that cannot ask for it).
What a reviewer should attack: that no saved password is released in the window while a
lookup runs and then fails; the retry's one-at-a-time guard and its 30 s wait.

### Round 2: the Windows ssh older than 8.4 is accepted for beta.39 (decision of 17 Dec 2026)

Review round 1 left one finding open: no Windows ssh older than 8.4 was probed, yet Windows
ships the Update ssh fallback, and the plan allows the fallback only after a failed probe.
The orchestrator's decision (17 Dec 2026) is **option 1: the unprobed Windows fallback is
accepted for beta.39.** The beta.39 consequence, said plainly: on Windows 10, whose own
`ssh.exe` is 8.1, a config that signs in with a password gets Update ssh with Check, and a
password-only machine cannot be added from that ssh until it is updated to OpenSSH 8.4 or
newer. At the base such a config could not be added either; the machines that had the old
path to lose were those already added by key.

Nothing behavioural changes in this PR, and no probe is built here. A **Windows probe goes on
the beta.40 list, before stable**: a pinned Win32-OpenSSH 8.1 client, checked against its
SHA-256, run on the Windows leg that already has a password-only sshd and the real helper as
the askpass (`tests/live/remote-password.live.ts`), with `DISPLAY` set, started once as today
(hidden console) and once with `detached: true`. It must read three things: the askpass ran
once, the output arrived over the pipes, and no console window showed for the askpass. If it
holds, `AskpassDeps.olderRule` is turned on for Windows in that one place (red first in
`askpass.test.ts`), and the spawn audit's DETACHED_PROCESS-with-pipes hazard
(`main-spawn-console-audit.test.ts`) is settled in the same change; if it fails, the fallback
stays and the run is cited. Until then no sentence says the rule "cannot run" there: it was
not used there because it was not probed (`app-platform-rules.test.ts` pins the words).
OpenSSH before 8.2 off Windows is not probed either.

### Round 2: the merge, and the five findings of the recheck

**The merge.** Before any fix, the aggregate (`origin/loop/beta/beta39-aggregate`, which holds
LEG39 PR 2) was merged in (a merge, never a rebase). The list on this branch is now ONE key,
`postCommandOpens`; it is not empty, so it is not pinned empty, and no old code is deleted (that
is PR 6). Conflicts, and which side won: `CHANGELOG.md` regenerated by `npm run changelog`;
`src/renderer/changelog.ts` both beta.39 entries kept; `src/shared/app-knowledge.ts` (the one very
long line) merged sentence by sentence, the aggregate's text standing with this lane's password
sentences laid over it, nothing dropped from either side; `saved-shape-map.test.ts` and
`config-types.test.ts` the list of one key; `pty-manager-route.test.ts` both sides removed the rows
they lifted (no Terminal only case is left on the usual path). Two tests needed a change with no
text conflict: `route-login-shells.test.ts` pinned the list at two keys, and
`teardown-ledger-helpers.test.ts` P6 drove its declined start with a saved password, now with a
post-connect command that opens a shell (`su -`); the remote Terminal only tab's P6 is listed as
not driven, with why (no shape of its own is left on the usual path).

1. **The Windows ssh older than 8.4 (major, open after round 1): accepted for beta.39**, the
   section above. The lane's part of option 1: the pin in `app-platform-rules.test.ts` now reads
   `askpass.test.ts`, `route-password.test.ts`, `saved-shape-map.test.ts`, `config-types.test.ts`,
   the broker, the protocol and this log for the claim that the rule is unable to run on Windows and
   for the credit of probe P2 with a console wait (three phrasings), and for the acceptance and the
   beta.40 probe; red first (two tests red), then the words fixed in the five files. Searched by `git grep` over the whole tree for
   those sentences; every instance is in the pin's list.
2. **A lease that crossed the retry time was handed out with no program (minor).** `lease()`
   judged the program with `problem()`, which starts the timed retry; with the clock past the retry
   time during the credential read, the retry started, read as running, and the lease went on and
   handed out `SSH_ASKPASS: null` (seen in the red run: the text `null` to a child). Now the lease
   judges without starting a look (`appProblem(false)`), waits again for any look another ask
   started (a loop), and where the program is none at its last step (the app's folder moved under
   it) ends in key sign-in with its note before any lease is stored. Three tests, red first
   (`askpass.test.ts`, "an owner-only copy that failed once").
3. **Connect read the ssh and never told the sign-in (minor).** `connect()` now calls
   `refreshSshVersion()` before the password check, as `prepare()` and the Machines state do.
   Searched every caller of `candidates()` and `signIn.problem()`: the Machines state (refreshes),
   `prepare()` (refreshes), `connect()` (fixed), the tab's own start (`passwordSignInOf`, which is
   synchronous; the tab says Check then Restart, and Check reads the ssh again through its lease),
   and the update flow's move plan (`move-plan.ts`, in the kept update code and synchronous; it
   reads Add's list as it stands, left as it is). Test: `route-password.test.ts`, red first.
4. **Every lease started a due retry (minor).** The same change as finding 2: a lease starts a
   look only where none has run for the program or a press (`retry()`) brought the retry forward;
   the timed retry is the tab's own ask. A key-only lease after a failed copy no longer waits for
   cmd.exe, a SHA-256 read and the owner-only rule's PowerShell. Test: "a lease to a machine that
   keeps no password does not try the copy again", red first.
5. **A stale comment and an ssh hidden while a look runs (nit).** `appProblem()` no longer returns
   none while a look runs before the ssh version is judged: an ssh already read as 8.1 is said
   (Update ssh) while the look runs, and the folder's name is said only once a look ended with none.
   The stale half-sentence that said a path counts as none until looked up is gone. Test: "an ssh
   already known to be too old is said while the lookup runs", red first.

Also found by the class search and fixed: `docs/USER_GUIDE.md` (How remote tabs work) still listed
a password sign-in among the shapes that start on the usual SSH path; it now says it starts nothing
and says why; pinned in `app-knowledge-password-sign-in.test.ts`, red first. The released beta.38
entry of the changelog says the same of beta.38 and stays as history.

The first dispatch of round 2 (run 49962722221, head `7bef2f1a6`) went red on Test part 3 of 4 on both
Windows runners, one file: `remote-os-windows-machine.test.ts`, its Linux control reached the usual path
through a login shell outside the sh family, the shape LEG39 PR 2 lifted (this lane's round 1 had
relied on it). The control now uses `su -`, the one shape left on the usual path; no expected value
changed. Found by running every test that plugs the remote helper's deps (45 files): it was the only
one red. Windows-only, so the local guards run does not reach it; the second dispatch is the one
recorded. The same merge also made `teardown-ledger-helpers.test.ts` match the WP1 legacy Codex gate
through one word in a comment (a file with no such word until then); the word is gone, the gate is
green, and no ledger, manifest or inventory file was touched.

Two commit headers are over commitlint's 120 characters, because a lint and a commit were chained
with a `;` that did not stop on the failure: `9ac58a391` (122, round 1) and `8c49553de` (126,
round 2). They cannot be amended here; CI lints the PR title only, so the squash title is the fix.

ADR-009 note, round 2 (for the pre-stable round): the broker's lease path changed. What to attack:
that a lease never hands out an endpoint with no program (`SSH_ASKPASS` null) and never starts a
copy of its own; that no saved password is released while a look runs and then fails (the lease
waits, judges again, and the password is released only at ssh's prompt over the endpoint); that
`connect()` reads the ssh again only where the ssh's version is what stops a password sign-in.
Nothing new is read, written or run on a machine.

### Round 3: the aggregate merged again (PR 4 in it), the NOT-YET list is empty

**The merge** (`cb3d9639a`, a merge, never a rebase): `origin/loop/beta/beta39-aggregate` at `640d90ab2`
(PR 2 and PR 4) into this lane. PR 4 lifted `postCommandOpens`, this lane lifted `password`, so
`REMOTE_NOT_YET` is EMPTY at the merged tip, and no remote tab takes the usual SSH path any more:
what the helper cannot run starts nothing and says its state. The old code (the SSH branch of
`pty-manager.ts`, `usualPath` in `remote-helper/index.ts`, `REMOTE_USUAL_PATH_STATE`, the `today`
class, `todayTabs`, `restoredTabs`, `lastPath`) is NOT deleted: that is PR 6.

Which side won, per conflicting file:

- `src/shared/remote-machines.ts`: the reasons keep `postCommandOpens` (class refused, the aggregate)
  and `password` and `oldSsh` (class machine, this lane); the states keep all three. Nothing from
  either side was dropped. One addition: `routeClassOf(reason)`, because with no key of class `notYet`
  the compiler calls `=== 'notYet'` unreachable (TS2367, four places); `route.ts` and the list's filter
  use it. The header and points no longer say a shape keeps the usual SSH path.
- `src/renderer/changelog.ts`: both beta.39 lines kept (the aggregate's After connecting line, then this
  lane's password line); the aggregate's login-shell line stands and this lane's copy of it is dropped.
  `CHANGELOG.md` regenerated by `npm run changelog`.
- `src/shared/app-knowledge.ts` (the one very long line): the aggregate's text stands, this lane's
  password sentences laid over it; its sentence that a config "keeps the usual SSH path where" is gone.
- `docs/USER_GUIDE.md`: one sentence that no tab takes the usual SSH path any more, naming the two
  states (Opens a shell; No password sign-in or Update ssh).
- `route-login-shells`, `route-states`, `route-tmux`, `saved-shape-map`, `config-types` tests: the
  aggregate's rows kept, this lane's password rows kept, and the empty list pinned by hand in every
  place that pins it (`route-login-shells`: `[...REMOTE_NOT_YET]` equals `[]`; `saved-shape-map`:
  `NOT_YET_BY_HAND = {}`, length 0, and no row is `via: 'today'`; `config-types`: `notYet` is `[]`;
  `route-states`: no state equals the Usual SSH path state). The loops over the list in those files
  (`for (const k of REMOTE_NOT_YET)`) now run no row, which is stated next to each, and each file
  pins the length first so a vacuous loop cannot hide a regrowth.

**Empty list: what was checked.** The type `RemoteRouteReason` stays the key set (no union becomes
`never`); `RemoteRouteClass` keeps `'notYet'` as a member (the old path's code still names it);
`REMOTE_NOT_YET` is a frozen empty array; nothing builds a sentence or a table from it (the usual-path
sentence is built from a reason, never from the list). The ADR-046 text "pinned at 12" is the decision
as taken and stays.

**The seam.** Tests that needed a shape on the old path (the SSH branch, `usualPath`, the usual-path
note, the resume target of a usual-path tab) reach it through `tests/unit/remote-helper/old-path-seam.ts`:
`takeTheUsualPath(reason)` sets one reason's class to `notYet` for one start and `restoreUsualPaths()`
puts it back. `REMOTE_NOT_YET` is computed once and never touched, so it stays empty. Where a test only
needed the saved password as an example, it now asserts the tab starts nothing and says its state
(`pty-manager-route-codex`, `config-accounts-machine`, `route-cutover`, `route-states`,
`launch-facts`, `claude-remote-resume`). PR 6 deletes the seam with the tests that need it.
`remote-os-windows-machine.test.ts` and `teardown-ledger-helpers.test.ts` are back to the aggregate's
versions (a saved password as the usual-path shape) with the seam around the one start; round 2's `su -`
control and the "remote terminal" P6 row are gone. The seam has no Codex word (the WP1 gate matches it).

**The class search for "a shape keeps the usual SSH path".** Method: `git grep -n -i "usual ssh path\|usual
path"` over `src`, `docs`, `README.md` and `tests`, each hit read in its sentence. Corrected (present tense,
no longer true): the Feature Guide's Remote sessions text and eight other passages in `app-knowledge.ts`
(code review, key file, Snap, canvas idle prompt, failing command, image paste for Linux and Mac, the dev
channels list), ten known-issue entries that described a tab on the usual path (closing an SSH tab at its
password prompt; a home with a space; code review refused; three container entries; the Windows attention
indicator; the Windows hooks, of which one clause, a session on this computer while the HTTP Hooks Gateway switch is off, is
true still and went back as an entry of its own at the aggregate merge (the last section), its other clauses being the old path's; a
Terminal only folder line; the key file), the user guide (three), the README
(five), the tips library (four), the guided tour steps (five), the helper protocol (two), `remote-machines.ts`
(header, point 5, the point on the cut-over), and the changelog's own beta.39 password line. Left as they
are: history ("until beta.38", "took the usual SSH path before"), comparisons ("as on the usual SSH path"),
the code and the tests of the old path (until PR 6), and the ADRs. Pins in `beta29` to `beta35` release-copy
tests, `app-knowledge`, `container-surfaces` and `app-knowledge-post-connect-cli` follow the new words.

**The recheck's two NITs.** (a) `ssh-exec.ts` said the older askpass rule "does not run" where an ssh is older
than 8.4; it now says the rule is not used (a Windows ssh, not probed); `remote-machines.ts` was reworded at
the merge. `app-platform-rules.test.ts` reads both files and fails on the two phrasings the comments used
(written in parts in the test, so this log does not hold them): red `f82a31f2c`, green `a4784eae0`. (b) This fragment cites by name, not by line (the citations of
`askpass.ts`, `route.ts` and `update-handover.ts` had moved), so there is nothing to re-read at the end.

**The PR 4 merge check's three findings** (the orchestrator's check of the PR 4 merge), reader
rows red `b1d847f03`, green `fde9ece23`:

1. MINOR, fail open: `{ [ -f x ]; }>/dev/null && bash` and `{ command -v nix; }>/dev/null 2>&1 && nix develop`
   (the closing brace with its redirection against it), and a redirection written before the test
   (`>/dev/null 2>&1 command -v nix && nix develop`, `2>/dev/null [ -f x ] && bash`,
   `2> /dev/null grep -q a b && bash`). `mayBeSkipped` counts the brace when the piece's first word is `}` alone
   or `}` then `<` or `>`; `programRun` steps over a leading redirection word and, when it stands apart, its
   target. Five refused rows, red first. The protocol's skip-check section says a group's closing brace counts
   whether or not a redirection follows it, written apart or against the brace.
2. NIT: `echo $(((1+2)*3)) && bash` and `n=$(((1+2)*3)) && bash` were refused (fail closed, wrongly): the
   pattern is now `/(?<![$(])\(\([\s(]*$/`. Two control rows must be rewritten. The old pattern was tried at
   every `((` of a run of brackets and read to the end of the run each time: 8000 brackets 36 ms, 80000 3.5 s;
   40000 in the timing row 817 ms before, 5.6 ms after (with the rest of the reading), asserted under 300 ms.
3. NIT, comments: `saved-shape-map.test.ts` (the nix develop rows no longer say a login shell outside the sh
   family is the first reason), `pty-manager-route.test.ts` (the header says the list is empty and the folder
   gate's bracket names the saved password as the shape), both in the merge commit, and
   `route-plain-terminal.test.ts` (an attach starts nothing on a Claude Code tab from PR 4), `d862945b7`. The
   "Not changed" sentence about the container comment is removed from the PR 4 fragment.

ADR-009 note, round 3 (for the pre-stable round; betas skip the adversarial pass): this round touches no
credential code. It changes the reader of the post-connect command (`post-connect-shape.ts`), which decides
when the app rewrites a command that opens a shell and refuses one the CLI could not start from: both
changes make it refuse MORE (a redirection beside a test is read as the test) except the arithmetic
expansion, which was refused wrongly and is now rewritten; it is still true that a command the reader cannot
read is refused. What to attack: a form of `$((`-like text that is a real arithmetic test and not an
expansion, now that a `$` or `(` before `((` ends the match (`$(( ... ))` is never a test; `( ((x)) > 1 )`
still is, being preceded by a blank).

Left for the orchestrator, and done at the aggregate merge (the last section): the description of the Conductor MCP server's `fetch_host_screenshot` tool
(`conductor-mcp-server.ts`, text only) said "for a session on the usual SSH path" (the file is on the
security-sensitive list), and `helper-threat-model.md` said a
NOT-YET shape takes the usual SSH path (written as built in beta.38). Windows ssh older than 8.4 stays unprobed (the
beta.40 list, before stable).


### At the aggregate merge (into beta.39, tip 50090a604 joined to the aggregate at 34d79fd6f)

One conflict, README.md (the Agent tools bullet: the lane dropped "or on the usual SSH path"; the aggregate replaced the
Cloud Agents bullet with the Orchestration preview bullet): both kept. The other files both sides changed (CHANGELOG.md, the
changelog, app-knowledge.ts, the tips library, the user guide, the CI workflow, the app-knowledge test) merged by themselves and
were read both ways: every sentence either side added is in the merged file.

The orchestrator's check of the lane (Opus recheck, 2 MINOR, 1 NIT), settled here:

1. MINOR, a known issue dropped too far. The sweep removed the whole entry that began "An SSH session to a Windows host on the
   usual SSH path" as true of the usual path only, but its clause about a session on this computer while the HTTP Hooks Gateway
   switch is off or the gateway is not running holds still: `providers/claude/local-launch.ts` calls `injectHooks`, the only
   step that merges the project's hooks, only while the gateway listens, and `writeLocalSessionSettings` still copies the user's
   own hooks into the session's settings file. The settings-scope text sends the reader to the known issues about project hooks,
   and none covered it. It is back as an entry of its own with its workaround (turn the switch on, or copy the project's hooks
   into the user settings), and the 'remote project hooks' test in `app-knowledge.test.ts` pins its two sentences and the
   settings-scope clause beside it (red first, 1 of 304; then 313 of 313 in the three app-knowledge files). The other two clauses
   of the old entry were the old path's (the Windows host; the Linux or macOS host whose attention setup, the shim's, did not
   complete) and stay out. The list of ten removed entries above is corrected.
2. MINOR, no CI on the lane's tip. The run 49966814873 was on an earlier commit. The integration merge's own run, dispatched on
   the merged aggregate with the helper build, the remote helper e2e and the Windows tests on, is the answer: its legs are read
   by test name in the orchestrator's report, not here.
3. NIT, taken. `REDIRECTION` and `REDIRECTION_ALONE` in `post-connect-shape.ts` now read `<<<` (as `<{1,3}`) and a
   `{name}` before the operator, so `<<< a grep -q a && bash` and `{fd}>/dev/null [ -f x ] && bash` are refused (a test behind
   a redirection). That change also let `exec {fd}>log` and `exec <<< a` through as steps (they run no program in bash and
   zsh); the merge check ran them in dash, where they end the shell, and the `exec` case was put back at the beta.39 merge
   (the last paragraphs of this fragment). The
   patterns stay one line each, so nothing was left out for readability. Red first: five refused rows in
   `post-connect-opens-reader.test.ts` and two step rows in `post-connect-shape.test.ts` (7 of 330); then the five post-connect
   files that run on this PC pass (439; `post-connect-opens-real-shell.test.ts` is quarantined here and runs in CI). The
   protocol's skip-check section names the two forms.

Text made true at the merged tree: the `fetch_host_screenshot` tool's description (the app saves a picture only for a session
that has to fetch it, the old SSH path, which no tab takes in this release), the helper threat model's sentence on a NOT-YET
shape, and a dated note on ADR-046, whose list is no longer "pinned at 12" (the decision and the beta.38 table are not rewritten).
The fetch tool's description is a string in a file on the security-sensitive list; nothing else in the file changed.

Citations, read both ways at the merged tree. This fragment cites none by line. The other beta.39 fragments' cites into files this
lane changed moved with the lane's lines: `route.ts` +19 to +21 (`routeSshTab` :573 to :592, `routeOf` :589 to :608, the
container's return :748 to :769, the `containerTargetOf` read :642 to :661, `CONTAINER_REF_WHY` :782 to :803),
`remote-machines-handlers.ts` +3 to +20 (:116, :491, :621 to :119, :511, :641; :515 to :535), `machines.ts` :2165 to :2180,
`update-handover.ts` :232 to :233, `remote-helper/index.ts` +2 (:1177 to :1179, :1531 to :1533), `ssh-exec.ts` +32 (:830, :1065 to
:862, :1097), `docs/USER_GUIDE.md` :1256 to :1261, and `app-knowledge.ts` :447 and :453 to :441 and :447 (the sweep took six
lines out above them; :232 did not move). The two container fragments and the Agent tools page 2 fragment carry the new numbers.
Did not move: `machines.ts` :255, :640, :707, :1677, :1720 and :1744, and README.md :72. The "were" lines of the Windows container
fragment name earlier numbers on purpose, and no ADR from 054 on cites a line. The statements in the PR 4 fragment and the preview
fragment that a cite "did not move" describe those merges and are left as written.

The orchestrator's check of this lane's merge into beta.39 (FINDINGS), settled at the beta.39 merge of the freeze lane:

1. MINOR, the remote parts of the Feature Guide's settings-scope and project-hooks text (`app-knowledge.ts`), which still describe the old path's setup. It is not this merge's: the release sweep takes it.
2. MINOR, the ADR-009 notes did not cover every security-sensitive path the lane touched. The note below is the answer.
3. NIT, taken: the `exec` case of `opensShell` in `post-connect-shape.ts` skips only a redirection with a digit or `&` in front again (`EXEC_REDIRECTION`), so `exec {fd}>log`, `exec {fd}>&1`, `exec <<< a` and `exec 3<<< a` are refused. They run no program in bash and zsh, but dash looks for a program named `{fd}` or stops on the here-string, and the shell ends with no state from the app. Red first: the two step rows of `post-connect-shape.test.ts` moved to the refused list with two sibling rows (4 of 150 failed); then the ten post-connect and surface files that run on this PC pass (529). The comment, the protocol's post-connect section and the item 3 above say so.
4. NIT, two records that contradicted themselves: the preview fragment's list of citations now has the `page-hidden-idle.test.tsx` cite among those that moved, and the paragraph "Left for the orchestrator" above is in the past tense.

ADR-009 note, the aggregate merge (for the pre-stable round; betas skip the adversarial pass): two more files of the security-sensitive path table are in this lane. `src/main/ipc/remote-machines-handlers.ts` (the first row, `src/main/ipc/**`): no new channel and no new argument; it wires the ProgramData copy of the askpass program with its owner-only rule, and the Machines state handler runs `ssh -V` again through `refreshSshVersion`. `src/main/conductor-mcp-server.ts`: the text of one tool's description only. The post-connect reader changed once more after round 3: reading `<<<` and a named descriptor before a test as a redirection makes it refuse five more forms, and the side effect that `exec` with only a named descriptor or a here-string ran as a step was taken back, so the reader refuses exactly what it refused before for `exec`. What to attack: a form of `exec` with a redirection that an sh other than bash reads differently, which must not be a step; the reader still fails closed on a command it cannot read.
