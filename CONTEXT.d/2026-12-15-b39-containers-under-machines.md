## 2026-12-15 -- CON39 PR 1: a container is an entry under its machine (beta.39)

Lane CON39, PR 1 of 4. A container stops being a set of fields on each
saved SSH config: the machine's record keeps one entry for each container
the user runs sessions in, and a config names "machine > container". PR 1
builds the entry, its strict reader, the field map the update uses, the one
save door, the picker's rows, and the update page's container lines, and
reads the new `sshConfig.containerRef` everywhere a saved SSH block is read.
It starts nothing differently: every container tab still starts on the usual
SSH path from the config's own runtime. Branch
`feat/b39-containers-under-machines`, base `e1d6ef5e0`. The decision is
ADR-054 (`architecture/decisions/2026-12-15-adr-054-...`).

### The entry and its field map, as built

- The entry, its type and strict reader: `src/shared/container-entries.ts`
  (`ContainerEntry` :26, `readContainerEntry` :74, `readContainerEntries`
  :98). Fields: name, engine (docker or podman), sudo, mode (join or
  start), shell (bash or sh), image (shown only), addedAt. No id, folder or
  secret; an entry with any other field is dropped whole and logged by its
  position (never by name). 100 entries a machine at most.
- On the machine's record: `RemoteMachineRecord.containers`
  (`src/main/remote-helper/machines.ts` :255), read by `readRecord` :640 and
  `readContainersField` :707, kept through a Check by `withContainersOf`
  :1529 (a Check builds the record afresh from its probe).
- The field map: `containerMap`
  (`src/shared/upgrade/container-map.ts` :87, `entryOf` :70, `mergedEntry` :77), over the
  old-data reader's output, never a second reader. Where each saved field
  goes:
  - runtime.type container becomes the entry; runtime.container is its name
    (a name the rule refuses keeps its reason `containerUnread`, no entry);
    runtime.engine its engine (absent reads docker); runtime.mode exec
    becomes join, start stays start; runtime.sudo its sudo; runtime.shell
    its shell (bash when absent).
  - runtime.containerDir stays the config's own: the entry holds no folder.
  - A 2.1.2 docker or podman exec post-command (read by
    `parseDockerPostCommand`) is read as an entry the same way; any other
    post-connect command stays a post-connect command, run on the machine
    before the container step (the default taken for question 4).
  - `dockerContainer` is the sidebar's badge only: never an entry on its
    own.
  - `hasSudoPassword` and the saved sudo password stay the config's:
    read through, never copied to a machine record.
  - `sshConfig.containerRef` is new: the container's name under the
    machine the config's address names. Written by no config in this PR.
  Two configs naming one container with other settings give one entry the
  pass never writes over, so it is one both can run on: the engine is the
  first config's by id (two engines cannot be merged), and sudo, start and sh
  are kept where either config has them (the review found the first-by-id
  rule gave the 2.1.2 seed's sudo container sudo:false for good). The others
  read through it, one log line for each that differs, no name or id in it.
  A container name is kept to 255 characters at most (the entry reader, so
  the save door, and the map; a config's longer name is refused in the map).
- The answer: `RemoteMachineView.containers`
  (`src/shared/remote-machines.ts`), set in `views()`
  (`machines.ts` :1744, inside `views()` at :1720): name, engine, sudo, mode, shell, image; never the
  time, an id or a secret. Sudo is in it (the brief's list left it out)
  because today's editor shows it.
- Picker rows: `pickerRows` (`src/shared/container-rows.ts` :45), with
  `machineShownName` :22 (the services panel's name rule, now one shared
  function that panel delegates to) and `CONTAINER_SEPARATOR` :16. Each
  machine, then its entries as "machine name > container name" (the glyph
  is U+203A, written as its code), a state only where the caller already
  knows it; nothing polls. No screen draws it yet (PR 2 and PR 3 do).
- The new channel `machines:remote:saveContainer`
  (`src/shared/ipc-channels.ts` :344; handler
  `src/main/ipc/remote-machines-handlers.ts` :535; preload
  `src/preload/index.ts` :1783; the request reader
  `src/shared/container-save.ts` :28; `RemoteMachines.saveContainer`
  `machines.ts` :2180). The request is exactly did, name, engine, mode, sudo
  and shell; the app window only; anything else is refused whole before the
  list is asked.
- The update: `RemoteMachines.containersFor` (`machines.ts` :1677) holds the
  entries for a machine being added (the page's Install, a tab's Install,
  Connect) and writes them in the same step as the record;
  `addContainers` :1702 adds those a record lacks and never writes one over;
  the silent pass is `containersPass` in `src/main/upgrade/move-engine.ts`
  :116 (the mark's flag is written by `markWritten` :103, once the pass's writes have landed), run at a start with no mark and once at a start whose mark has no
  `containers` flag (`move-record.ts` :45, `moveRecordRead` :49). It writes
  records only.
- The page: each row lists its containers, one line under the configs line
  (`machines-move.ts` `containerLines` :83; `MachinesMoveStep.tsx` :150), as
  the row's name and the container's. No new control, no sentence. The row's
  `containers` come from the plan (`move-plan.ts` :139).
- Today's editor: the Runtime section of the session dialog
  (`SessionDialog.tsx` :492 on, helper `SessionDialog/container-entry.ts`)
  shows the entry's engine, mode, sudo and shell where the config's machine
  keeps one for the container named, and saves what changed to the entry
  before the config, and to the config's own runtime too (`mirrorRuntime`):
  every tab still starts from that runtime, so a setting the dialog kept and
  the launch ignored would have been a regression. A setting the user did not
  touch stays as the config had it; the saved sudo password is kept whatever
  the entry says. Where the config's machine is added and keeps no entry for
  the name (`machineAt`, `entryMake`; a config made or renamed after the
  update), the save makes the entry through the same door. A door refusal
  of a change stops the save and is said in the dialog's validation line (a
  change the entry did not take is not half saved); a make the door refuses (a
  machine that keeps its 100 already) lets the config save, with its runtime
  from the form as it always was. Convert holds the parsed docker line as the
  config's own runtime, so a setting the user leaves alone stays as the line
  had it, whatever the entry says, and a setting they change reaches both the
  entry and the runtime. A name over 255 characters holds Save.
- `containerRef` is read through one reader, `readContainerRef`
  (`container-entries.ts`: the name as written, nothing trimmed, 255 at most)
  by the route and the badge; the sign-in config pick and the usual-path
  guard treat any value but undefined as a container config. It is read by:
  the type (`src/shared/types.ts` :88, and `ssh-options.ts`), the launch binding (taken from the SAVED config, never
  the request, and not by the partner's plain shell,
  `spawn-credential-binding.ts` :128), the update handover
  (`update-handover.ts` :233), the route (`route.ts` :661, `containerTargetOf`: a
  name that reads was `container` on the usual path in this PR and goes to the
  helper placed in the container since PR 2, one that does not is
  `containerUnread`), the guard that starts nothing on the usual path for it
  (`index.ts` :1179, `CONTAINER_REF_WHY` `route.ts` :803), the badge (`transportBadge.ts`
  :52), the sign-in config pick (`hostAccounts.ts` :225), the partner block
  (`multi-spawn-rule.ts`) and the renderer's carriers (`useLaunchConfig.ts`,
  `session-persistence.ts`, the two stores' types, `electron.d.ts`).

No reason key is new; no script is new; no file in the SSH statusline's
blast radius is touched.

### Defaults taken for the four open questions

1. Add container is built from the approved parts, with a canvas mockup of
   its own in PR 3.
2. The engine's sudo stores no new secret: `sudo -n`, else the config's saved
   sudo password read through, else the sign-in dialog.
3. Nothing stays in a container between sessions.
4. A container config's own post-connect command runs on the machine before
   the container step.

### Designs dropped (fewer parts)

An entry per config; an entry carrying an id, a folder or a secret; adding
entries from what an engine lists; giving a machine only the entries of the
config being added (every saved config that reaches the machine contributes,
by the one rule); mirroring the entry's settings into every config's own
runtime (only the config being edited takes what its user changed, while its
launch reads that runtime).

### A fix on the way

The mark a start with nothing to ask writes silently recorded every machine
already added as skipped; it now says added, as the page's own mark does
(`move-engine.ts` :86, own commit with a red test). Nothing reads the answers
back.

### The review's findings, and what was done (one fix round, new commits on top)

- MAJOR, the editor wrote only to the entry while every launch reads the
  config's own runtime: fixed by option (a). A changed setting also reaches
  the config's own runtime; the What's New line says so. The editor's display
  stays the entry's values (the brief's wording); a config whose own copy
  differs from a merged entry shows the entry's until its user changes one.
- MINOR, the first-by-id rule wrote sudo:false for the seed's sudo container:
  sudo, start and sh are kept where any config has them; engine stays the
  first config's. The seed's result is pinned.
- MINOR, no entry for a container config made or renamed after the update:
  the editor makes it on a save where the machine is added. A start still
  does not; PR 2's launch reads through the field map or says Not found.
- MINOR, the containers flag was written before the queued records write had
  landed: `addContainers` answers whether it landed, and the mark is written
  without the flag first, with it once every queued write has landed; a
  failed write leaves the pass to run again. Tested with a store whose write
  rejects and one whose write is held.
- MINOR, no length bound on a container name: 255, in the entry reader, the
  field map and the dialog.
- NIT, containerRef read three ways: one reader for the route and the badge.
- NIT, the ADR and the type comment claimed more than the code: reworded.
- NIT, old-data reads a docker line beside runtime host as a container
  (pre-existing): pinned in the field-map test, named above for PR 2.

### The recheck's findings (1 MINOR, 3 NIT), folded at the merge into beta.39

- MINOR, Convert wrote the runtime from the entry's values, not the line's (a
  no-sudo line on a machine whose entry had sudo saved sudo:true, with no saved
  sudo password; a bash line became sh): fixed. The parsed line is held as the
  config's own runtime at Convert and used where the saved runtime was; three
  tests, red before the fix (a no-sudo line beside a sudo entry keeps no sudo,
  a sudo line with a folder and sh beside an entry with none keeps all three,
  and a changed engine reaches both the entry and the runtime).
- NIT, wording still describing the replaced first-by-id rule (the field map's
  comment, the editor helper's comment, ADR-054 Decision 3): reworded.
- NIT, a refused make held the whole config save (a machine that keeps its 100
  entries refuses a 101st): a refused make now lets the config save as it
  always did; a refused change still holds it. One test each way.
- NIT, the sudo merge's rationale held only if PR 2's launch tries the engine
  without sudo first: the field map's comment says so, and the PR 2 list below
  carries it as a prerequisite.

### ADR-009 note

Betas skip the adversarial pass; this lists, for the one at stable, each
security-sensitive path PR 1 touches, as what the code does:

- IPC and preload: one new invoke channel, `machines:remote:saveContainer`.
  It is registered with the other `machines:remote:*` doors, answers the app
  window's main frame only (`trusted(event)`, as Rename), takes one object of
  exactly six fields read by one reader before anything else, and writes the
  machine's record. The preload sends only those six fields, whatever the
  caller adds. A stranger's call starts no ssh and writes nothing (held by
  tests, red under a mutant that drops the check). The update's own handler
  (`upgrade-move-handlers.ts`) reads the app's own mark file, beside
  remote-machines.json, for the engine.
- Credentials: the sudo password is never copied to a machine record. An
  entry holds the yes or no of "the engine needs sudo" (kept on where any
  config that names the container has it); the saved sudo password stays the
  config's, kept under its own key, and the editor keeps it whatever the
  entry says. The update's pass reads no secret. A test reads
  the stored records raw for any secret, id or folder.
- Launch: the saved block a launch is bound to (`spawn-credential-binding`)
  now carries `containerRef` from the SAVED config only, never from the
  request, and not into the partner's plain shell. A config that names a
  container under its machine starts nothing on the usual SSH path (which
  would run it on the machine itself). The update handover
  (`update-handover.ts`, `savedSshOf`) carries `containerRef` from the SAVED
  config only, as the binding does. Nothing in the remote launch is
  constructed from an entry yet: that is PR 2's.
- The update runs nothing on a machine or in a container.

### What PR 1 leaves for the next PRs

- PR 2: the container tab through the session helper, probes first. A
  prerequisite for it: an entry's sudo:true must not refuse a config that ran
  without sudo (the merge turns sudo on for a container where any config had
  it, so a user in the docker group with no sudo rights would regress for a
  config that never used sudo). Try the engine without sudo first, as PR 3's
  detection does, or detect at the first helper start, before the Q2 default
  (sudo -n, then the saved sudo password, then the dialog) is applied. The
  rest of PR 2: the
  launch reading the entry (until then the editor writes a changed setting
  to the entry and to the config's own runtime; PR 2 removes the second
  write), the config naming "machine > container" (writing `containerRef`),
  read-through for a config whose machine keeps no entry for its container
  (the editor makes it on a save, a start does not), the rule the route
  follows for a docker line beside a Runtime saved as host (the field map
  reads it as an entry, as the old-data reader does; pinned in the field-map
  test), the readers PR 1 did not need: the
  detached destination identity, the End-remote exec target
  (`pty-handlers.ts` :822), the SSH flow overlay's persistence gate, and the
  Feature Guide's Runtime paragraph (`app-knowledge.ts`), which needs
  nothing while the launch is unchanged.
- PR 3: Add container on the Machines page (its canvas mockup first), the
  picker's screen (`pickerRows` has none yet), the image field on the save
  door.
- PR 4: Windows with Docker Desktop.

### Surfaces (the user-facing sweep)

- What's New: a 2.1.3-beta.39 entry (`src/renderer/changelog.ts`,
  `CHANGELOG.md` regenerated, in sync). The first lane to merge adds the
  entry; the others add their lines to it.
- `app-knowledge.ts`, `tips-library.ts`, the guided tour and Feature Guide
  cards, `README.md`, `docs/USER_GUIDE.md`: need nothing in PR 1. Nothing a
  user does changes what a launch does, and no screen is new; PR 2 and PR 3
  own the Runtime paragraph, a tip and a card.

### Scope

The proof is for: the 2.1.2 stable seed and the beta.38 seed's SSH configs
(every container config of both mapped or refused by name), the Linux and Mac
fake machines of the upgrade harness, and the engine over a memory store. Not
proved here: a live machine (no live SSH matrix was run; none of the
SSH statusline blast radius is touched), a Windows machine, a real engine,
the packaged app. The independent passes that ran: a separate review of the
build and its fix round (its findings are above), then the recheck of that fix
round, folded at the beta.39 merge. None is still owed. No adversarial pass was
run: betas skip it (the ADR-009 note above).
