## 2026-12-15 -- TK1 PR 1: Tokenomics sleeps while its page is closed (beta.39)

Branch `feat/b39-tokenomics-asleep`, base `acf9d79f9`, no upstream on purpose. PR 1 of
TK1. Not started: TK2 (page states), TK3 and TK4 (other machines), LG1 (the Logs
page reusing renderer-leave), IN1 and IN2 (Insights). The rule it builds: Tokenomics
does no work while its page is closed (no worker, no folder watch, no timer), and
opening the page reads what changed since last time from each file's saved place.
Accounts stay the grouping. Nothing moves usage between accounts or to Not recorded,
and a session's account is still recorded as it happens.

### What changed

- Asleep is the normal state. At app start and on a settings save the service
  starts nothing: no fork, no pricing fetch, no registry listener, no account
  folder follower, no timer.
- Three ways in. The page (a hold): one worker, watching, for as long as the page
  is on screen. A short wake (a lease): every main-handler query and every session
  attribution opens a worker with `watch:false`, waits for it, does its one thing.
  The grace: 60 s after the last hold or lease lets go, an unref'd one-shot timer,
  then the worker is stopped the way the off switch stops it. Off in Settings wins
  over all three.
- Worker (`src/main/tokenomics/tokenomics-worker.ts`): `open.watch` (absent means
  true, so a worker of the build before this change behaves as it did), a
  `{type:'watch'}` message (asking twice changes nothing), and while not watching
  the incremental scheduler, the all-files pass and the folder watchers do nothing.
  Switch `watching` :390, `open` :1581, `watchOn` :1587, `case 'watch'` :1613,
  guards at :1002, :1282 and :1445.
- Read before switch: a session that changes account reports its transcript path;
  the worker first reads that transcript (and its subagent files) to its end under
  the OLD account, then records the new one. `reportedTranscript` :1457,
  `readSessionToEnd` :1493, `setSessionAccount` :1517. A path that fails the check
  records the account with no read and logs one line that names no path.
- Service (`src/main/tokenomics/tokenomics-service.ts`): `TK_GRACE_MS` :58,
  `isTokenomicsAsleep` :229, `wake` :234, `armGrace` :244, `holdTokenomics` :262,
  `withTokenomics` :281, `stopTokenomics` :333, `noteTokenomicsSessionAccount` :373.
  The account folders of the other harness, last named, and the attributions kept with their
  transcript path, are kept across sleeps so a worker opens with them and names no
  folder twice (one walk per wake, not two).
- Supervisor (`tk-supervisor.ts`): `watching`, `setWatching()`, `whenReady()`, the
  transcript path kept beside the account (`keptSessionAccounts()` hands on
  `[session, account, path?]` in one call, the shape its option takes).
  `whenReady()` refuses at once when the restarts are used up or the worker faulted
  before it was ever ready, so a read made in that worker's grace is not made to wait
  the 15 s query timeout for what will not come.
- New channel `TOKENOMICS2_ON_SCREEN` (`src/shared/ipc-channels.ts:390`, handler
  `src/main/ipc/tokenomics2-handlers.ts:184`, preload `setOnScreen`
  `src/preload/index.ts:1807`): `{onScreen:boolean}`, zod strict, answered only
  for the app window's main frame. One hold per window.
- `src/main/ipc/renderer-leave.ts:18` `onRendererLeave(sender, fn)` returns a
  detach: the renderer going away (destroyed, gone, a main-frame navigation that
  is not same-document) lets go of the hold. Lifted from
  `provider-accounts-handlers.ts`, which keeps its own copy for now (see later).
- Renderer: `tokenomicsStore.ts` init says on screen BEFORE it asks `indexStatus`,
  dispose says off screen. `TokenomicsPage.tsx` and `TokenomicsSettings.tsx` are
  not edited.
- Services: `ServiceHealth.onDemand`. A Tokenomics row with no worker, on and
  asleep, is stopped and on demand: its word is "asleep" and Restart is disabled
  with "Wakes on open". The title bar pill skips an on demand row that is stopped
  or starting, so a worker coming up for a read is never a Starting alarm; a crashed
  or degraded row still decides it. The service pushes a Services update when the
  worker lets go.
- Perf: `scripts/perf/cdp-sample.cjs page <view> <selector> <out.json>` (and
  `scripts/perf/README.md`, "Reading a closed page") opens a page once and reads
  the renderer's metrics and the Services rows before and after.

### Every reader of the index, as built

| Reader | Now |
| --- | --- |
| Page reads (summary, sessions, session detail, accounts) | `withTokenomics`: a short wake, worker not watching, let go after the grace. While the page holds the service they use the watching worker. |
| `index-status` | Waits for the worker to be ready, answers the database's own status (never a default while one is waking), and falls back to the supervisor's status when the worker reports a fault. |
| Rescan | Still `getTokenomicsSupervisor()`: only the open page presses it, and the open page holds the service. Asleep it answers not running. A rescan on a worker that is not watching would not start a pass: a later item. |
| Settings panel's accounts list | `accounts` query: a short wake. |
| The page's push listeners | Attached per supervisor start (`onTokenomicsStart`), so the worker the hold wakes is forwarded from its first message. |
| Session attributions (`index.ts` record sink) | `noteTokenomicsSessionAccount`: a short wake, the account recorded, the transcript path passed for read before switch. |
| Services row | The supervisor's own health while one runs, else asleep (`isTokenomicsAsleep`) or off. |
| Config save | `refreshTokenomicsConfigs` reaches a running supervisor only; a sleeping service reads the saved configs at its next wake. |

### What still runs while closed, and why

Nothing of Tokenomics except two things: the 60 s grace timer after a hold or a
lease (unref'd, one at a time, cleared when the worker is gone) and the
attributions kept in memory (bounded, handed to the next worker). The off switch is
read on a settings save, not on a timer. After the grace there is no process, no
watcher and no timer. The database file and each file's saved place stay on disk.

### Security note (ADR-009, betas run no adversarial pass)

Paths touched: IPC (a new channel, `TOKENOMICS2_ON_SCREEN`), preload (the bridge
gains `tokenomics.setOnScreen`), and the worker reading a file whose path a session
reports.

The new channel takes one boolean, strict, only from the app window's main frame,
and can only start or let go a worker the service already knows how to start.
A renderer leaving lets go of its hold. The existing read handlers (summary,
sessions, session detail, accounts, index status) have no sender check, as before,
and each can now fork a worker. For one read, that worker stays up for up to about
90 s after it: the 15 s ready wait (`whenReady`, `DEFAULT_QUERY_TIMEOUT_MS` in
`tk-supervisor.ts`), the query's own 15 s timeout, and the 60 s grace. It is a
bound per read, not a cap: every read takes the grace back and arms it again when
it lets go, so a caller that keeps reading keeps the worker up for as long as it
keeps reading. It costs CPU and memory only; it returns nothing it did not
already return. The reported transcript path is
untrusted (it comes from a session): it is read only when its name is exactly
`<session id>.jsonl`, it is a plain file (checked with lstat, never through a link),
and its real path lies inside the projects folder the worker was opened on.
Otherwise the account is recorded with no read, and one line is logged that names no
path. No credential, keychain, updater, `webPreferences`, PTY argument or MCP code is
touched, and no dependency changed. None of the files in the SSH status line blast
radius is edited, so the live SSH matrix (retired, not run) does not apply.

### Readings (taken by the orchestrator on the VM, installed app on the staging root)

From `scripts/perf`, with `sample-processes.ps1` over the same minutes:

- R1 closed: `node cdp-sample.cjs state`, then `node cdp-sample.cjs window 60 r1.json`
- R2 opening: `node cdp-sample.cjs page tokenomics '[data-testid="tk-rescan"]' r2.json`
- R3 open: `node cdp-sample.cjs window 60 r3.json` (page still open)
- R4 closed again: `node cdp-sample.cjs page <other view> <selector> r4a.json`, wait
  70 s, `node cdp-sample.cjs state`, then `node cdp-sample.cjs window 60 r4.json`

R4 should match R1 (row stopped, no pid, no worker process), and R3 should match R2.

### What a wake costs

Each wake starts the price refresh the app's start used to make once. With a price
cache under 24 h old it reads two cache files and asks the network nothing; with a
stale cache, or offline, it makes one HTTPS attempt (10 s timeout, asynchronous, nothing waits
for it) per wake. Closed, a wake is each new session's attribution after the
worker has let go, and each page open or read. Accepted: pricing is read
fresh at each wake by design. A wake that only records an attribution could skip it (a later
item).

### Dropped, and defaults taken

- Dropped: the proposal's "read first the transcripts the live sessions reported".
  The page's pass reads from each file's saved place, which already catches
  everything, so the ordering was one more part to keep.
- Dropped: a second kind of worker for short wakes. One worker, opened with
  `watch:false`, told to watch if a page arrives.
- Defaults taken for the three open questions: a short wake per attribution (no
  batching), long passes only while the page is on screen plus the 60 s grace, and
  the readings taken by the orchestrator on the VM.
- A pre-existing slip fixed in its own commit pair (red then green): Tokenomics
  switched off read "stopped" with a Restart. It now reads "off", "Off in Settings",
  as the hooks gateway does.

### Surfaces

Done: `src/renderer/changelog.ts` (two entries) and `CHANGELOG.md`;
`src/shared/app-knowledge.ts` (Services, pill, Tokenomics passages); `README.md`;
`src/renderer/tips-library.ts` (two tips); `src/renderer/training-steps.ts` (the
Tokenomics tour step). Needs nothing: the known-issues list (nothing ships with a
live workaround) and the Feature Guide cards (no new page or panel).

### Left for later

- Move `provider-accounts-handlers.ts` onto `renderer-leave.ts` (LG1 reuses it).
- Rescan on a worker that is not watching.
- The rail's dot stays as it is: its only writer is the Tokenomics page's store, so
  after the page tab rule it can light only while the page is on screen. For the
  Tokenomics page review (TK2).
- A `getSessionAccount(sessionId)` reader in `tk-db.ts`, used by the worker's read
  before switch in place of the one prepared statement it now makes on
  `tk_session_accounts` (`tokenomics-worker.ts`, `setSessionAccount`), which ties the
  worker to a table the db module owns. `tk-db.ts` was not this lane's.
- TK2, TK3, TK4, LG1, IN1, IN2.
