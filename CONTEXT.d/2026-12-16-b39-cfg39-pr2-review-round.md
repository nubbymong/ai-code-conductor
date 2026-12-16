## 2026-12-16 -- CFG39 PR 2: the review round of the container rows (beta.39)

Branch `feat/b39-config-editor-containers`. An independent Opus review of PR 2 (the
spec pass and the UX pass) found defects in the container rows. This round fixes each
or says why it stands. The red tests are one commit (`test(config-editor): red - the
review round...`, 24 cases red on the tip, 2 in the older container test file for the
table, the rest guards); the code is the next commit. Both read
`tests/unit/renderer/config-editor-containers-review.test.tsx`.

### What was fixed, by finding

- A saved sudo password was deleted on a Save while the editor did not know the entry
  of the container (Not found, a machine not added, machines still loading), though the
  row said Saved. `draft.ts containerNeedsSudo` now keeps what is saved where it cannot
  read the entry; Remove, an entry that needs none and a Runtime on a machine that is
  read still drop it. Three red cases (one each for the three unknowns) plus the Runtime
  pair.
- A config that stores its container as a Runtime edited a Folder the start ignores
  (`remotePath`; a start reads `containerDir`). Folder now shows and sets the Runtime's
  `containerDir` (`draft.ts folderValue`, `withFolder`, `runtimeOut`; unchanged saves
  write the stored Runtime exactly), refuses a directory the container cannot take only
  when changed, and a pick of a named container carries that folder into Folder. A hover
  on Folder says it is inside the container.
- A stored `containerRef` is read as the route reads it (exact; a name with a space, or
  not text, is its own row, Runtime not valid, saved as stored: `DraftContainer` kind
  `unread`).
- The machine's own row, beside a picked container row on a machine that is not added,
  did nothing and trapped the arrow keys; it now takes the container away and keeps the
  target.
- Convert hands focus to the container row it picked; a Runtime with no engine draws the
  Docker stamp; a container row carries its whole `machine > container` as its hover
  (`NdChoice.title`) and the muted machine part gives way first (CSS beyond the mockup,
  named in the rule's comment).
- A container whose entry needs sudo with no password saved says No sudo password on the
  Sudo row, the Secrets line and the shut More line (`notes.ts`, a state, never a hold).
- Words: the After connecting hover points at "a container the machine lists"; its input
  is named After connecting and points at its state; the hold's hover is in plain words;
  the beta.39 What's New no longer names "Start stopped", a label no screen shows.
- The table of fields (`places.ts`): Container directory is Folder's; Engine, mode, shell
  and needs sudo are marked `entry` (its entry's under the machine, set by no row here)
  instead of claiming a place; `sshConfig.runtime.containerDir` is Folder's.
- The known issue is widened (a listed container's settings cannot be changed either,
  and there is no workaround for that), and the PR 2 fragment and ADR-056's amendment
  state the difference from the mockup (no run state) that an earlier line misreported.

### What stands, and why

- **The blocker (no screen creates or edits a container entry).** It is a sequence
  fact, not a code defect this lane can mend: the editor's seven rows were the only
  renderer caller of `machines:remote:saveContainer`, and the Machines page's add and
  edit is CON39 PR 3, not built. Keeping a path to the door would rebuild the rows the
  approved design removed. The fix is the order: PR 2 goes into a beta with CON39 PR 3,
  or PR 1's container rows stand until then (nothing is lost). The known issue and the
  merge condition in the PR 2 fragment say so.
- **The walkthrough pictures of the old dialog.** No surface shows them: the Session
  configuration step uses the app's own hero (`training-steps.ts`, with the comment above
  its `screenshotFilename`), and `config-editor-surfaces.test.ts` pins that neither
  `step-session-options.jpg` nor `step-terminal-configs.jpg` is a step's picture. Nothing
  to change; the unused files can be recaptured at the cut.
- **The `COMMAND_FIRST_MISSING` coupling.** The hold is keyed off the route reason
  `containerPostCommand` on purpose: the route is main's and the reason is its public
  sign that a command beside a named container is not run on the machine first. The
  coupling is named for the CPC39 merge: the merger must check that the route runs the
  command on the machine first for a `containerRef` config before the reason goes (the
  editor's hold lifts by itself with it); the tests that branch on the reason
  (`machineFirstBuilt`) follow it. Nothing in this lane may edit `src/shared` beyond
  what it was given, so no flag is exported here.
- **ADR-054's description of the editor's save of an entry** (CON39's file) is
  superseded in part by ADR-056's amendment; this lane does not edit ADR-054. The
  orchestrator or CON39 should add one line there.

### Defaults taken

An unknown entry keeps a saved sudo password (never asks for one); a stored Runtime's
Folder is its `containerDir`; a name that does not read is carried as stored; the
machine's own row on a machine that is not added drops the container.

### ADR-009 note

Window only, as in the PR 2 fragment: no IPC, preload, argv, credential or
`webPreferences` change; nothing under `src/main` is touched. The one credential-adjacent
change is that the window now deletes a saved sudo password in fewer cases (never for an
entry it cannot read); the delete still goes through the existing credentials channel.
