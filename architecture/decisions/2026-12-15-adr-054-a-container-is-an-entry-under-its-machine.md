# ADR-054: A container is an entry under its machine; a config names "machine > container"

- Status: Accepted (2.1.3-beta.39, lane CON39, PR 1). The four questions the
  brief left open took its stated defaults (below).
- Date: 2026-12-15
- Related: ADR-053 is the last ADR on the beta.38 aggregate at this lane's
  base, so this is 054; another lane may take the number first, in which case
  this file is renumbered when that merge lands. The machine record
  (`src/main/remote-helper/machines.ts`); the update's move (the beta.38
  upgrade migration, `src/main/upgrade/`); ADR-009 (the lane's fragment has
  the note).

## Context

A container was a set of fields on each saved SSH config: the engine, its
name, the mode, sudo, the shell, a folder. Two configs that name one
container each held a copy, and the copies drifted. The machine, which the
session helper is installed on and which the Machines page lists, knew
nothing of the containers on it. The next steps (a container tab that goes
through the session helper, an Add container on the Machines page, Windows
with Docker Desktop) all need the machine to say which containers it has.

## Decision

1. **An entry on the machine's record.** `RemoteMachineRecord.containers`
   holds one entry per container the user runs sessions in:
   name (the key, the one name rule every container command is built from),
   engine (docker or podman), sudo (the engine needs it on this machine),
   mode (join: run in it while it runs; start: start it when stopped, then
   join), shell (bash or sh), image (shown only) and when it was added.
   Nothing else: no container id (ids change when a container is
   re-created; an id is read fresh at each start), no folder (a folder
   belongs to the config that starts there), no secret. The reader is
   strict (`src/shared/container-entries.ts`): an entry that does not read
   is dropped and logged by its position, never guessed, and a field an
   entry does not hold drops the whole entry. At most 100 entries a
   machine. A Check, which rebuilds the record from a probe, keeps them as
   it keeps the user's name for the machine.
2. **A config names "machine > container".** The new
   `sshConfig.containerRef` is the container's name under the machine the
   config's address names. The config holds no container fields of its own
   once it has one. The readers of a saved SSH block read the field (the
   type, the launch binding, the update handover, the route, the badge, the
   sign-in config pick, the partner's plain block, the renderer's
   carriers), but for the three the container tab takes (the detached
   destination identity, the End-remote exec target, the SSH flow overlay's
   persistence gate; named in the lane's running log). The route and the badge
   read it through one reader (the name as written, nothing trimmed, at most
   255 characters). A config that has it never runs on the machine itself by
   being read as a plain one: the usual SSH path starts nothing for it.
   This build writes no config with it; the container tab through the
   session helper (the helper runs inside the container and leaves no
   session file behind it) is the next step and writes it.
3. **The update writes the entries; it touches nothing.** The old-data
   reader's output goes through one field map (`containerMap`): the
   structured runtime, the 2.1.2 docker or podman exec post-command, and
   the config's engine, mode, sudo and shell, grouped by machine and
   container name. A machine added in the update's move gets its entries in
   the same step as its record, a machine added later from a config gets
   the entries of every saved config that reaches it, and a computer whose mark is beta.38's gets one silent
   pass for the machines already added (the mark gains a `containers`
   flag, written only once the entries are on the disk, so a failed write
   leaves the pass to run again). It writes records only: no ssh, no exec,
   nothing placed or started in a container, no entry written over one the
   machine has. Nothing is ever added from what an engine lists. Two configs
   that name one container with other settings give one entry the pass never
   writes over, so it is one both can run on: the engine is the first
   config's by id (two engines cannot be merged), and sudo, start and sh are
   kept where either config has them. The others read through it, one log
   line for each that differs.
4. **One save door.** `machines:remote:saveContainer`, from the app window
   only, takes exactly the machine's id, the container's name and its engine,
   mode, sudo and shell, and writes the machine's record. Any other field or
   a value outside its set is refused whole, before the machine list is
   asked, and again by the list.
5. **The picker's rows are one pure function** over the machines answer
   (`pickerRows`): each machine, then its containers under it as "machine >
   container", a running or stopped state only where the app already knows it
   from its last list or start, never polled.
6. **Today's editor keeps working.** Where the config's machine keeps the
   entry, the Runtime section shows the entry's four settings and a save
   writes what changed to the entry (through the door, before the config)
   and to the config's own runtime, which every tab still starts from until
   it runs through the helper; a setting the user did not touch stays as the
   config had it, and its saved sudo password is kept whatever the entry
   says. Where the machine is added and keeps no entry for the container
   named (a config made or renamed after the update), the save makes the
   entry through the same door. A change the door refuses holds the save (a
   change the entry did not take is not half saved); a make it refuses (a
   machine that keeps its 100 already) lets the config save as it always did,
   since the launch reads the config's own runtime.

## Defaults taken for the brief's four open questions

- Add container is built from the approved parts and a canvas mockup comes
  with its own PR (PR 3).
- The engine's sudo: no new stored secret. `sudo -n`, else the config's saved
  sudo password read through, else the sign-in dialog.
- Nothing stays in a container between sessions.
- A container config's own post-connect command runs on the machine before
  the container step.

## Designs dropped

- An entry per config (the copies that drifted), and an entry carrying a
  container id, a folder or a secret.
- Adding entries from what `docker ps` lists: nothing is added that the user
  did not name.
- Giving a machine only the entries of the config being added: every saved
  config that reaches the machine contributes, by one rule.
- Mirroring the entry's settings into every config's own runtime: a second
  home for the same field. Only the config being edited takes what its user
  changed, and only while its launch reads that runtime; the container tab
  through the helper (PR 2) reads the entry and the mirror goes.

## Consequences

- Until the container tab goes through the session helper, a container tab
  still starts on the usual SSH path from the config's own runtime, so the
  editor writes a changed setting to both the entry and that runtime. The
  next step makes the launch read the entry and removes the second write.
  A config that names the same container with settings other than the
  entry's shows the entry's in the editor and keeps its own until its user
  changes one.
- An entry the user changed is never written over by the update, and an
  older config is never rewritten: its fields stay readable.
- The mark's `containers` flag is the first change to the beta.38 mark's
  shape; a reader that does not know it ignores it.
