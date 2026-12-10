## 2026-12-10 -- beta.33 lane V5 recheck: the journals script's sh block now runs on a real sh in CI (planning #570)

The independent recheck of V5's review round found one MINOR: the `journals` script (a temporary
name written under noclobber, a hard link to the real name, then the removal of the temporary name)
had never run on a real sh. Run 48443367775 skipped the POSIX Test job, and the remote helper e2e
"real-shell rows" step ran another file, so the script's only evidence was text pins and
`bash --posix -n`. A defect on dash or the Mac's sh would first have shown after the merge.

What changed (lane base 80e2e0ecc):

- tests/unit/remote-helper/journals-real-shell.test.ts registers each system's block on that system
  only, with a plain `if` around its describe (as session-folder-real-shell.test.ts does), so a run
  holds no skipped row. scripts/ci/vitest-ran.mjs fails unless every row passed, and counts a
  skipped one as not passed, so the Windows block, left skipped on a POSIX runner, would have failed
  the leg. A POSIX run with no RUNNER_TEMP is now an error at load, never a skip.
- .github/workflows/ci.yml, on both the Linux job and the Mac job of the remote helper e2e, right
  after the session folder's real-shell verdict: a step that runs the file with `--retry=0` and its
  own report (`vitest-journals-real-shell.json`), a verdict step (`scripts/ci/vitest-ran.mjs`), and a
  row in the leg's job summary. Nothing else in the workflow changed, and no input was added.
- tests/unit/scripts/remote-helper-e2e-job.test.ts pins the two steps on every Linux and Mac entry
  (position, condition, shell, command, environment, verdict, summary row), the file's registration
  and its load-time error, and the verdict's treatment of a skipped row. It also moves the offsets of
  the app steps' existing pins past the two new steps. Each new pin was run red against a mutant
  that removes its words (scratch log of the run, not tracked).

What the first dispatch found (run 48451339041, on 281bad8f6): on both Linux legs and macos-arm64
seven of the file's eight rows passed on the real sh, and the eighth ("a name with a space is not
copied; values of another shape are refused by the script itself") was refused by the test home
guard before the script started: it hands the script `..` and `../<id>`, the guard resolves a
relative argument against the spawn's working folder, and from the checkout `..` is the runner's
work folder, which is in a real home. That is a test defect, not a script defect. It was not run
again. The spawn now runs in the test home (a folder in RUNNER_TEMP), where `..` is that run's own
folder, in a temp area; the script reads no relative path. The guard's own rule is run on the CI
layout (POSIX paths, nothing on disk) in remote-helper-e2e-job.test.ts: it refuses exactly those
two values from the checkout and none of the values from the test home.

The closing dispatch (run 48454124348, on 48de15426; only `remote_helper_e2e` set, to true, and every
other input at its default). The run's own conclusion is cancelled, from macos-x64 alone (below).
Every other remote helper e2e leg passed: linux-x64, linux-arm64, macos-arm64, windows-x64 and
windows-arm64. The branch tip after this fragment is one docs-only commit above the dispatched
48de15426 (this file is all it adds).

- linux-x64 (image ubuntu-26.04), linux-arm64 (ubuntu-24.04-arm) and macos-arm64 (macos-26-arm64):
  the journals file ran 8 of 8 on each, the verdict step passed (`vitest-ran: 8 of 8 tests passed`),
  and the leg's summary row reads `journals script real-shell rows (sh, aicc_planning#570): passed`.
  The eight cases, each passed on each of the three legs, from the report each leg uploaded:
  1. copies the old id's `subagents/` under the new id, the workflow journal at
     `workflows/<run>/journal.jsonl`, the user's own (umask 077);
  2. a file already there is kept, never replaced, and a second run copies nothing new;
  3. a temporary file an earlier exec left (cut off mid-copy) is not counted as kept, and the file
     is copied whole beside it;
  4. a destination folder that cannot be made is refused as unwritable, and nothing is written;
  5. nothing is written until the new id's transcript is there, and a missing project, companion
     or `subagents/` folder copies nothing;
  6. a link in the source is not followed, one in the destination is never written through, and
     nothing lands outside;
  7. a destination folder that is a link is refused;
  8. a name with a space is not copied, and values of another shape are refused by the script.
- The shell is each image's own `/bin/sh` (the file runs `/bin/sh -c`): dash on the two Ubuntu
  images and the system sh on the Mac, with the Mac's BSD find, cat, ln and wc. The run's output
  does not name the shell, so that is the image default, not a reading.
- macos-x64 ran none of its later checks in either dispatch, this lane's two steps and every
  check before them included, so it is not evidence for or against the journals rows. Its step
  "Install tmux from Homebrew" (before this lane's steps, and not touched by it) ran the job's
  whole 40 minutes in the first dispatch and was cancelled; in the second it ended after 36
  minutes, the device check was cancelled at the 40 minute timeout, and every step after it was
  skipped. The step's log says the runner is Intel macOS, for which Homebrew no longer builds
  bottles, so it built tmux and its dependencies from source (openssl@4's make alone took 6 to 7
  minutes, ncurses 10). The same step took 7 seconds on the same entry in runs 48443367775 and
  48433164459, run within the two hours before. It is an image and Homebrew fault, not a fault of
  this lane, and it is not fixed here: the lane may change only its own two steps in the
  workflow. The follow-up is a change to that step (a timeout, a cached tmux, or not building
  from source), or a longer job timeout. The Intel entry's sh stays unread: the evidence for the
  Mac is macos-arm64, and for Linux the two Ubuntu legs.

ADR-009 note for #320: this lane's change is a test file, its pin test, and two test steps in the CI
workflow. No product code (src/) changed, so nothing at the IPC, preload, Conductor MCP server,
PTY argv, credential, updater or webPreferences boundary moved. The workflow's permissions stay
`contents: read`, and no secret, action, input or network call was added: each step runs an
existing test file and the existing verdict script. It is not a security-sensitive path under
ADR-009, and needs no attack pass of its own. The pre-stable round that V5's own fragment names
still looks at the journals script's write path and the local cross-profile copy.

This closes the MINOR in the 2026-12-09 fragment of this lane ("the sh half of
journals-real-shell.test.ts has not run on a real sh"). No changelog entry (the cut writes it).
