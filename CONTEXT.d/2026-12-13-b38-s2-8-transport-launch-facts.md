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

- The directory holds it as an opaque `object` (`Slots.transport`, :453). The
  directory imports nothing from the remote helper and never reads a field of
  the part.
- The doors:
  - `transportPartOf(id, make?)` (:1087): a read never makes one. The first
    write makes the part, refused after the close (S2.7.4's closed rule;
    `openScopes` reopens the tab).
  - `dropTransportPart(id)` (:1099).
  - `transportParts()` (:1108), for the walk over open terminals.
- A part that holds anything keeps its record: `settle`, :479.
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
  `remoteTabStoresForTest` (:2264) keeps its three keys, answered from the
  part.
- Index.ts has three fewer module maps (15 to 12). The teardown ledger's
  neighbour row now names the part. RATCHET stays 10 of 10, since
  pty-manager.ts gained no map.
- `endings` in `remote-helper/session.ts` (:1222) stays where it is. It
  settles at the remote process's end, not at the end of the app's run,
  and it is keyed by the remote session, not the tab.

### Launch facts

- `Run.launch: LaunchFacts | null` (:254) has these fields:
  - `machine`: 'local', a registered machine's id, or null. Never 'local' for
    a tab on another machine: `sayLaunch` refuses a say of 'local'.
  - `route`: 'local', 'local-helper', 'remote-helper' or 'ssh'.
  - `configuredFolder`: resolveCwd of the config's folder on this computer,
    never a resume's. It names a folder served from this computer only when
    `machine` is 'local'; a remote tab's is the same resolution of its
    config and is no machine's root.
  - `designatedWorktree`: a folder, or null.
  - `labelFolder`: the resume's folder, else the config's, as given.
  - `resumeUuid`.
  - `configId`: kept only when it passes CANVAS_CONFIG_ID_RE.
  - `configLabel`.
- Where the fields come from, exactly. This is the first place the rule is
  written down, so it is written narrowly:
  - `machine`, `route`, `configuredFolder`, `designatedWorktree` and
    `configId` come from the launch's own options and the places that
    decide them. None comes from anything an agent or a remote machine
    writes (a transcript, a status line, a hook event, a terminal title).
  - `labelFolder` and `resumeUuid` are the launch's resume option, a
    conversation target, and that target can first have been read off a
    transcript: a restored tab's saved target, and the target a managed
    (account) launch's Restart carries through its project-check wait (the
    re-entry passes the binder's conversation as `options.resume`). They are
    labels only. Nothing may authorise on them, and no served folder is
    made from them.
- The provider is the run's `agent`. The account is not copied (see
  `accountOf`). A type check (:325) fails the typecheck on any key that
  names an account or a profile.
- How the facts are set:
  - `beginLaunch` (:1032) is called from the launch's own options before its
    spawn (`pty-manager.ts` :2415).
  - Each fact the spawn decides is said once by the place that decides it
    (`sayLaunch`, :1039; the first say of each fact wins, and a say of machine
    'local' is refused):
    - `spawnPlainPty` and `spawnAgentPty` say 'local' (`session-helper/manager.ts`
      :3693, :3706);
    - the manager's `track` says 'local-helper' (:2247);
    - the take-over says 'local-helper' (`pty-manager.ts` :5569);
    - `remoteHelperPty` says 'remote-helper' (index.ts :894) and the machine
      its start resolved (:1048; the sign-in start at :1827). It answers for
      every start of that door, so a start that started nothing, a NOT-YET
      shape whose folder or user the old path refuses (a note) and one that
      waits for the helper's update are 'remote-helper' too;
    - the old SSH path says 'ssh' (`pty-manager.ts` :2469). Nothing else
      says it, and a remote launch whose route nobody said reads
      'remote-helper' (`takeLaunch`), never 'ssh';
    - the designated worktree is said at :5569, :5578 (before the second
      provider's start, by a rule that answers a throw with none, as that
      provider's own does) and :5840.
  - The adoption takes the facts (`takeLaunch`, :1049).
  - A start that fails leaves none: `dropSpawnClaims`, :770.
- No fact is read from the terminal's class, and nothing is saved. The
  sources of the fields are as in "Where the fields come from" above.
- `localServedFolders(run)` (:1070) lists the folders this computer may serve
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
- Review round (an independent review of the first tip), each with its row:
  - a said machine 'local' is taken (red: the say-'local' row);
  - an unsaid remote route reads 'ssh' (red: the unsaid-route row);
  - the worktree rule's throw is not answered with none (red: the
    throwing-rule row, which was also red on the first tip);
  - the sign-in start's machine say is taken out (red: the three remote
    sign-in rows), and the terminal tab's machine say is skipped (red: the
    three remote terminal rows);
  - the refusal of a NOT-YET shape's folder says 'ssh' (red: its row);
  - the label ignores the resume, and the configured folder is taken from it
    (red: the managed Restart row, and the resume row).
- Bench: base and branch alternately, 8 pairs in both orders, 400 tabs per
  round, 7 rounds after a warm-up, heap read after gc.
  - Local launch, close and exit are flat.
  - A helper tab's launch and exit are within the spread once the order is
    reversed. The first order showed the branch 8 to 17 percent slower; the
    reversed order did not.
  - Heap is up about 0.15 MB, flat across rounds: the code, not each tab.
  - Output per chunk is flat.
- Line counts:
  - `pty-manager.ts`: 6949 to 6980 (cap 7464);
  - `remote-helper/index.ts`: 2222 to 2272;
  - `session-directory.ts`: 939 to 1129;
  - `session-helper/manager.ts`: 4022 to 4028.

### ADR-009 note

Betas skip the adversarial pass, so none was run here. Three things to
record for the pre-stable round:

- The launch facts are meant to become the source of the folders the Agent
  Canvas serves. That is why `configuredFolder` is never a resume's or a
  transcript's folder, and why `configId` is checked against
  CANVAS_CONFIG_ID_RE. The rule is exact, not general: `machine`, `route`,
  `configuredFolder`, `designatedWorktree` and `configId` come from nothing
  an agent or a remote machine writes; `labelFolder` and `resumeUuid` are
  the launch's resume option, which can be a conversation target first read
  off a transcript (see "Where the fields come from"), so they are labels
  only and no served folder may be made from them. `configuredFolder` is a
  folder of this computer only when `machine` is 'local'. A reader that
  breaks either is the thing to attack in that round.
- Three spawn paths were edited, each with argv and env unchanged:
  - pty-manager.ts: a function call before the spawn and say calls at the
    decisions (the second provider's is before its start, the rest after
    their decision); the pinned spawn calls and import line are untouched.
  - src/main/session-helper/manager.ts: spawnPlainPty and spawnAgentPty
    each make the same spawn call as before and then a say call (route
    'local'), and track, where the helper takes a tab's terminal as its
    own, makes one say call (route 'local-helper').
  - src/main/remote-helper/index.ts: remoteHelperPty is split into a
    wrapper (it says the route 'remote-helper' when the start answers a
    terminal) plus startThroughHelper, the start as before. The tab's open,
    started and held facts (before, the stores openTabs,
    startedThroughHelper and heldAs) moved onto the tab's transport part.
    The kill and exit wrappers let go of open and started through the
    identity-checked letGoOf (a fact goes only while it is still that
    terminal); held goes at the renderer's kill door (forgetStart) or the
    tab's next start, with no identity check. A say call names the machine
    a launch resolved.
    passwordSignInOf and the credential calls are unchanged.
- The SSH blast radius is touched (pty-manager.ts). The live SSH matrix is
  retired, so it was not run.

### What the Canvas steps can rely on

- Every adopted run started by `spawnPty` has frozen launch facts. A run
  adopted with no launch under way has null.
- `machine` is 'local' only for a run on this computer, and no say of
  'local' is taken: a remote tab's `machine` is a registered machine's id,
  or null.
- `configuredFolder` is the config's folder, resolved on this computer. It
  names a folder to serve from this computer only when `machine` is 'local';
  for a remote tab it is no root (`localServedFolders` gives none).
- `labelFolder`, `resumeUuid` and `configLabel` are labels only. The first
  two are the launch's resume option, which can be a conversation target
  first read off a transcript; serve nothing from them.
- `route` is 'ssh' only for a start the old SSH branch took, and 'remote-helper'
  for every start of the remote helper's door, one that started nothing
  included.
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
- CI sighting, lane run 49153299791 on 7e2403ca3. It had one red job,
  Remote helper e2e (windows-x64), in the saved-password test
  (`tests/e2e/remote-app-machine.spec.ts` :2083). Its Check (:2159, through
  `checkMachine` :978) failed at :903 with "password: Check: the Machines
  page said nothing within 180000 ms". The main log the run uploaded
  (`app-machine-readings.json`, `mainLines`) has
  "[remote-helper] checked aicc sp@127.0.0.1:2223 (1a3bdd80): passed", and
  its readings end at password-add with no password-check. So main says the
  Check passed, and its notice never reached the Machines page.
  - Cause: UNKNOWN. Not reproduced on the next head: run 49159510007 on
    de5535d5a had that leg green. Not re-run, and no fix. The lane touches
    no renderer, IPC or Machines code.
  - If it happens again, compare the failing line with :903 and the main
    log with the line above.
