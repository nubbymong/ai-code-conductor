## 2026-12-10 -- beta.34 lane FT, session:load waits for the durable saves (recheck NIT)

Follows the lane FT entry (2026-12-10-b34-freeze-tracking.md). The independent recheck of the fix
round found one NIT, and it is fixed here.

### The finding

The fix round made the GitHub sidebar's loadSessions wait for the durable session saves asked for
before it, but the session:load handler (loadNewest, then the file read) still read the file
without waiting. Reachable only when a load runs while a durable save is still flushing: the
Resume prompt's refresh, or a renderer reload with no synchronous flush before it (a dev reload).
The usual crash and close paths flush synchronously first. Two consequences:

- The load could offer the set from before that save.
- If the file it read was damaged (recovered from .bak) or legacy-shaped (migrated), its
  atomicWriteSessionState landed and bumped the file generation. The flushing save was then
  answered 'superseded' (true to the renderer) while the disk held the LOADED, older state:
  "success only once written" broken the way the fix round's MAJOR 2 described. The comment on
  fileGeneration also said every synchronous write that landed holds the newest state any save
  asked for, which the load's recovery and migration writes do not.

### The fix

- index.ts: the session:load handler does `await durableSavesSettled(5_000)` before
  `sessionDurability.loadNewest()`, as loadSessions does. The load no longer runs while a durable
  save is in flight (past the 5 s bound it goes on, as loadSessions does).
- session-state.ts: the fileGeneration comment now names the load's recovery and migration writes
  as bumps too, says what they hold (the state the load read) and says why session:load waits.
- Tests: a source pin in session-clear-owed-restart.test.ts (the wait comes first, then
  loadNewest); the loadNewest pin in app-session-durability.test.ts accepts the wait before it; and
  in session-state-durable-save.test.ts the order as behaviour, for a legacy-shaped file and for a
  damaged file with a .bak: without the wait the load's write makes the save 'superseded' with the
  older state on the disk, with the wait the save lands first, the load reads it and writes
  nothing.
- Mutants, each red under its pin: the wait removed, loadNewest swapped for load, and the wait
  moved after the load (source pins); atomicWriteSessionState no longer bumping, and
  durableSavesSettled settling at once (behaviour tests).

### For the ADR-009 pass before stable (planning #320)

Betas skip the adversarial pass; this touch is listed for the one round before stable:

- IPC: the session:load handler waits, bounded at 5 s, for the durable session saves asked for
  before it. What it reads and returns is unchanged, its channel and arguments are unchanged, no
  channel is added.
