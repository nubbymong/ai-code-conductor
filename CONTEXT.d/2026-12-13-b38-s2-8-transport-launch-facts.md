## 2026-12-13 -- S2.8: a tab's transport part, and every run's launch facts (beta.38)

Two changes, and nothing a user sees changes with either.

1. The three per-tab stores of `src/main/remote-helper/index.ts` (`openTabs`,
   `startedThroughHelper`, `heldAs`) are now one part kept on the tab's record
   in `src/main/sessions/session-directory.ts`.
2. Every run carries `launch`: what its launch said of itself, one frozen
   record per run, for every kind of tab.

The evidence for "no answer changed" is
`tests/unit/sessions/transport-by-moment.test.ts`. It is 184 rows, written by
hand from the code at the lane's base (fcc981dd7) and green there before any
source line. Its expected values have not changed since; the one later edit
to it only changed how a kind's options are built, so the WP1 gate does not
count it.

### The transport part

- The directory holds it as an opaque `object` (`Slots.transport`, :428). The
  directory imports nothing from the remote helper and never reads a field of
  the part.
- The doors:
  - `transportPartOf(id, make?)` (:1059): a read never makes one. The first
    write makes the part, refused after the close (S2.7.4's closed rule;
    `openScopes` reopens the tab).
  - `dropTransportPart(id)` (:1071).
  - `transportParts()` (:1080), for the walk over open terminals.
- A part that holds anything keeps its record: `settle`, :454.
- In `remote-helper/index.ts` it is
  `TransportPart { open, started, held }` (:265). The helpers are
  `transportOf` (:266), `setTransport` (:271, which drops the part once it
  holds nothing), `letGoOf` (:278, the identity check) and `forgetStart`
  (:284).
- Every fact keeps its own let-go points, as before:
  - `open` goes at its terminal's own exit and at its kill (the wrapper,
    identity-checked).
  - `started` goes at the kill (the wrapper, identity-checked), at the next
    start through the helper, and at T1.
  - `held` goes only at the next start through the helper and at T1.
    A natural exit keeps it, as before.
  - T1 is `forgetRemoteHelperTab` (:437, called from `ipc/pty-handlers.ts`
    :2046). Its first two lines are now `forgetStart`, the part's let-go.
- Every door kept its name, its answers and its callers.
  `remoteTabStoresForTest` (:2262) keeps its three keys, answered from the
  part.
- Index.ts has three fewer module maps (15 to 12). The teardown ledger's
  neighbour row now names the part. RATCHET stays 10 of 10, since
  pty-manager.ts gained no map.
- `endings` in `remote-helper/session.ts` (:1222) stays where it is. It
  settles at the remote process's end, not at the end of the app's run,
  and it is keyed by the remote session, not the tab.

### Launch facts

- `Run.launch: LaunchFacts | null` (:254) has these fields:
  - `machine`: 'local', a registered machine's id, or null.
  - `route`: 'local', 'local-helper', 'remote-helper' or 'ssh'.
  - `configuredFolder`: resolveCwd of the config's folder, never a resume's.
  - `designatedWorktree`: a folder, or null.
  - `labelFolder`: the resume's folder, else the config's, as given.
  - `resumeUuid`.
  - `configId`: kept only when it passes CANVAS_CONFIG_ID_RE.
  - `configLabel`.
- The provider is the run's `agent`. The account is not copied (see
  `accountOf`). A type check (:301) fails the typecheck on any key that
  names an account or a profile.
- How the facts are set:
  - `beginLaunch` (:1007) is called from the launch's own options before its
    spawn (`pty-manager.ts` :2412).
  - Each fact the spawn decides is said once by the place that decides it
    (`sayLaunch`, :1012; the first say wins):
    - `spawnPlainPty` and `spawnAgentPty` say 'local' (`session-helper/manager.ts`
      :3693, :3706);
    - the manager's `track` says 'local-helper' (:2247);
    - the take-over says 'local-helper' (`pty-manager.ts` :5566);
    - `remoteHelperPty` says 'remote-helper' (index.ts :892) and the machine
      its start resolved (:1046; the sign-in start at :1825);
    - the old SSH path says 'ssh' (`pty-manager.ts` :2466);
    - the designated worktree is said at :5566, :5576 and :5837.
  - The adoption takes the facts (`takeLaunch`, :1021).
  - A start that fails leaves none: `dropSpawnClaims`, :745.
- Nothing in the facts comes from a transcript, a status line, a hook event,
  a title or the terminal's class. Nothing is saved.
- `localServedFolders(run)` (:1042) lists the folders this computer may serve
  to a run. It has no caller yet. It is pinned equal to what the two
  registration sites hand the canvas store today, for each kind, in a
  project folder and in the home folder.

### Checks

- Mutants. Each one below turned a named test red:
  - the exit wrapper clears the route mark;
  - a natural exit clears the hold;
  - the identity check is dropped;
  - a Restart keeps the old part;
  - the part dies with the run;
  - machine 'local' for a remote tab;
  - configuredFolder taken from the resume;
  - a transcript's folder re-begins the label;
  - the account is copied (and, as a type, fails the typecheck);
  - the served list drops the worktree;
  - a failed start keeps its facts;
  - track's say is dropped.
- Bench: base and branch alternately, 8 pairs in both orders, 400 tabs per
  round, 7 rounds after a warm-up, heap read after gc.
  - Local launch, close and exit are flat.
  - A helper tab's launch and exit are within the spread once the order is
    reversed. The first order showed the branch 8 to 17 percent slower; the
    reversed order did not.
  - Heap is up about 0.15 MB, flat across rounds: the code, not each tab.
  - Output per chunk is flat.
- Line counts:
  - `pty-manager.ts`: 6949 to 6977 (cap 7464);
  - `remote-helper/index.ts`: 2222 to 2270;
  - `session-directory.ts`: 939 to 1101;
  - `session-helper/manager.ts`: 4022 to 4028.

### ADR-009 note

Betas skip the adversarial pass, so none was run here. Three things to
record for the pre-stable round:

- The launch facts are meant to become the source of the folders the Agent
  Canvas serves. That is why `configuredFolder` is never a resume's or a
  transcript's folder, and why `configId` is checked against
  CANVAS_CONFIG_ID_RE.
- The pty-manager spawn path was edited, with argv and env unchanged: the
  edits are a function call before the spawn and say calls after the
  decisions, and the pinned spawn calls and import line are untouched.
- The SSH blast radius is touched (pty-manager.ts). The live SSH matrix is
  retired, so it was not run.

### What the Canvas steps can rely on

- Every adopted run started by `spawnPty` has frozen launch facts. A run
  adopted with no launch under way has null.
- `machine` is 'local' only for a run on this computer.
- `configuredFolder` is the config's folder, resolved.
- `designatedWorktree` is non-null only for an agent run on this computer, in
  a primary checkout that is not the home folder or above it.
- `localServedFolders` is today's registration set, minus the home floor,
  which the reader keeps. The canvas store's own floors (home, the resources
  folder, a volume root) still apply.

### Old names still alive (for beta.39, S2.10)

- `remoteTabStoresForTest`'s keys: openTabs, startedThroughHelper, heldAs.
- The ledger's REMOTE family keys.
- `whenHeldKnown` still tells held from not-held by the terminal's class. The
  route fact does not.

### Open points

- 'local-helper' is said when the helper takes the terminal at the spawn. A
  hold that fails later, after which the tab starts the usual way, leaves
  the fact as it was said.
- A start through the helper lets go of the earlier route mark first. That
  can settle a record that holds nothing else mid-spawn, and the start's own
  write makes it again.
- A write to a tab whose record already went after its close makes a new
  record. That record lasts until the terminal's exit or kill lets go.
