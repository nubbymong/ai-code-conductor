## 2026-12-16 -- PREV39 PR 1: Earlier agents, nothing lost (beta.39)

Cloud agents was retired in beta.37: one line on its page, nothing starts, and the
saved list (`CONFIG/cloud-agents.json`) kept byte for byte for 2.2. Nothing read that
list, so a user who made agents before beta.37 could not see any of them. This PR
gives them back, read-only, from the page that replaces Cloud Agents: one quiet entry,
Earlier agents, that opens a list of every agent they saved, with its prompt and
output to read and copy. It is the first of three PRs of the Advanced Orchestration
Preview lane, and merges first: the preview replaces cloud agents only once the agents
a past user saved can be seen. PR 2 (the preview) and PR 3 (the dead cloud agent
renderer code and the bridge methods only it called) are later runs.

### What it does

- `src/main/earlier-agents.ts` (`listEarlierAgents` :39, `earlierAgentOutput` :64): the
  one reader. It reads through `readConfig('cloudAgents')` only (:30), a plain read
  that opens the file, parses it and answers null on any failure. Never
  `readConfigChecked` (whose default moves an unparseable file aside to
  `<name>.corrupt-<ts>`, a write), never the persist latch, never the cloud agent
  manager (no import: `tests/unit/main/earlier-agents.test.ts` holds the source to
  that, and to no write call). Missing, not a list, or unparseable: an empty list. A
  record without a text id is skipped.
- The row, as the handler writes it (the type is `EarlierAgentRow`,
  `src/shared/types.ts:692`): `{ id, name, prompt, status, at, hasOutput }` and `error`
  only when a non-empty one was saved. `prompt` is the saved description (`''` when
  there is none), `at` is `updatedAt`, else `createdAt`, else 0, `hasOutput` says an
  output was saved without carrying it. `status` is `completed`, `failed` or
  `cancelled` as saved, and `stopped` for everything else (`running`, `pending`, any
  other value, none): a quit ended it and nothing resumes it. Newest first (agents
  saved at the same time keep the later one first). No folder, config or profile id,
  account e-mail, provider account, model options, cost, duration or token figure
  ever leaves main.
- `cloudAgent:getOutput(id)` answers that agent's saved output as it was saved, or
  `''` (an id that is not a string, an unknown id, no output). The 512 KB cap is the
  saver's, not the reader's.
- No new channel. `src/main/ipc/cloud-agent-handlers.ts`: `registerCloudAgentHandlers`
  now takes the window getter (:24; called with `getWindow` at `src/main/index.ts:1050`);
  both read handlers check `appWindowSender` (:25, used at :33 and :34, the app
  window's top frame only, as `agent-tools-handlers.ts` does) and answer `[]` or `''`
  to anything else. The five write channels keep their retirement answers (PR 3
  removes them with their last caller). `config:loadAll` and `config:save` still
  refuse the key (`RETIRED_CONFIG_KEYS` is untouched).
- The bridge types of `list` and `getOutput` (`src/preload/index.ts:998`,
  `src/renderer/types/electron.d.ts:933`) name the rows; their implementations are
  unchanged.
- `src/renderer/components/EarlierAgents.tsx`: the entry (the words Earlier agents and
  the count, in the quiet 11 px tabular count the list headings use) and its dialog
  (`DialogOverlay`, `DialogPanel`, `DialogHeader`, `DialogBody`, `DialogFooter`, the
  focus trap). It is there only when the list holds at least one agent. A row is the
  name, the status word (Completed, Failed, Cancelled, Stopped) and the date; opening
  one shows Prompt, then Output (asked for when the row is opened), then Error when
  there is one. Copy prompt sits on the Prompt label's line and Copy output on the
  Output label's (`navigator.clipboard.writeText`), so each is in view whenever its
  block's top is. No sentence anywhere, no store.
- Display only: names, prompts, outputs and errors go through `stripSpoofableText`
  line by line (newlines stay, controls and bidi characters become spaces, no line is
  cut); the copy buttons write the saved text exactly.
- `CloudAgentsPage.tsx` keeps its one line (its `data-testid="cloud-agents-retired"`
  moves from the wrapper onto the line, so the line's text is still exactly the words
  and the entry under it is not inside it) and shows the entry under it. Its file name,
  the view id and `data-tour="nav-cloud-agents"` are as they were.

### Defaults taken (named so they can be reversed)

- The date is the Machines page's "Last seen" date (the date branch of `seenText`,
  `src/renderer/utils/machineList.ts`): "14 Nov", with its year in another year. Copied,
  not imported, so a change to that page's wording does not move this one.
- A section an agent did not save is left out, with its button: no Prompt and no Copy
  prompt for an empty prompt, no Output (and no request for it) and no Copy output for an
  agent with `hasOutput` false. An output that was saved and could not be read (the call
  failed, or answered `''`, which a saved output never is) keeps its Output label with
  the two words Not read and no Copy output, and is asked for again each time its row is
  opened.
- One row is open at a time; the outputs read are kept while the dialog is open, so a row
  opened again asks for nothing, and are dropped when it closes. The opened row is brought
  into view (`scrollIntoView`, nearest), and the overlay anchors the panel to the top, so
  a row opening grows the panel downward and moves nothing above it.
- The list is read once each time the page is shown (the page host's rule: a page that is
  not on screen runs no effect), not when the dialog opens. A copy reads Copied on its
  button for 1.5 seconds and then its own words again, as the app's other copy buttons do
  (the button has a least width, so nothing moves, and is announced politely).
- `cloudAgent:list` is not strict about an argument (the Agent tools reading is): the
  renderer sends none, and the answer does not depend on one.

### After the first review

The independent review of PR 1 had twelve findings, all dealt with. Ten changed the
dialog, its words and its tests (each pinned red first in
`tests/unit/renderer/earlier-agents.test.tsx`: fifteen cases red against the code as it was,
five mutants of the fix each red). The other two are hand-over notes below (the four stale
comments and the two ledger rows). The ten:

- The copy buttons were under all the blocks, below the fold at the app's minimum window
  with a long output. Each is now on its block's label line.
- An output that failed to read was never asked for again: it now says Not read and is
  asked for again when the row is opened again.
- The centred panel moved when a row opened: it is anchored to the top now.
- The entry's count and words were top-aligned in the button: centred now.
- The copy feedback was a silent tick that never cleared and widened the button: Copied for
  1.5 seconds, a least width, announced politely.
- The status and date columns were ragged: a slot each, right-aligned, the date slot kept
  empty when there is no date. A cut name is whole in its `title`.
- The user texts (What's New, CHANGELOG.md, the Feature Guide's pages text, the User Guide)
  said an agent that was running when the user updated reads Stopped. An earlier version's
  own quit path could leave such an agent saved as Failed (the manager's close listener, and
  `cleanupStuckAgents`), so only what the reader does is certain: they now say an agent
  still saved as running reads Stopped, and a test pins the three places.
- The scroll that brings the opened row into view is on `useOnChange` (keyed on the open row), not a
  plain effect: `tests/unit/architecture/page-effects-run-once.test.ts` flagged it on the merged tip,
  because under the page host every effect runs again at each show. The effect that stops the
  Copied clock also clears a Copied still waiting for it, so a page hidden within the 1.5 seconds
  does not show Copied when it is shown again (a test hides and shows the page).
- `tests/e2e/cloud-agents.spec.ts`: the page's wrapper has its own test id
  (`cloud-agents-page`) and the first test asserts the page holds exactly one control, the
  entry; the second asserts both copy buttons are in the viewport. The spec's slots (two
  hooks, three tests) are unchanged.

The aggregate tip was merged in again at 40e15debb (the Logs idle lane): one conflict, the
pages line of `src/shared/app-knowledge.ts`, kept both sides.

### What it leaves for the later PRs

- PR 2: the Advanced Orchestration Preview replaces the retired line; the entry moves
  into the page header, before Close, and `CloudAgentsPage.tsx` becomes the lazy-loading
  page. `README.md:72`, the tips library, the guided tour's rail card, the issue form's
  area and the rail label are PR 2's surfaces (no tip or tour change is needed while the
  page still says one line). Four comments in files that are not this lane's still say
  that nothing in the app reads or shows the saved list (true of the renderer's config
  path only now): `src/main/config-manager.ts` (the comment on `RETIRED_CONFIG_KEYS`,
  :66-68, which also says main answers every request with the retirement words),
  `src/renderer/utils/configHydration.ts` :503-506 ("nothing in the app shows or counts an
  agent"), `tests/unit/config-renderer-boundary.test.ts` :111-114 and
  `tests/unit/config-manager.test.ts` :230-232 ("nothing in the app reads it"). They are for
  the release owner to correct together, the next time those files are edited.
- PR 3: `NewAgentDialog.tsx`, `agent-hub/`, `cloudAgentStore.ts`, the five write
  handlers and the bridge methods only they called, and the tests of all of them.

### Remote

None. The saved agent list only ever lived on this computer (cloud agents ran here), so
Earlier agents has no remote side.

### Surfaces (the sweep)

- Done: `src/renderer/changelog.ts` (one line added to the existing 2.1.3-beta.39 entry)
  and `CHANGELOG.md`; the Feature Guide's pages text in `src/shared/app-knowledge.ts`
  (what Ask Conductor knows: the first sentences of the pages section); `docs/USER_GUIDE.md`.
- Needs nothing in PR 1: the tips library (Earlier agents is a recovery path, found where
  the retired line is, not a feature to learn), the guided tour and Feature Guide cards,
  `PRIVACY.md` (nothing is sent anywhere; the list is read from the user's own settings
  folder and shown on this computer), the issue form, and `README.md` (its Cloud Agents
  line is still true; PR 2 rewrites it).

### Proof

- Red then green, in order: `tests/unit/main/earlier-agents.test.ts` (red at its import,
  the module absent; green with `src/main/earlier-agents.ts`); the two read cases and the
  sender cases of `tests/unit/main/cloud-agent-dispatch-ipc.test.ts` (red against the
  retirement answers; green with the handlers); `tests/unit/renderer/earlier-agents.test.tsx`
  (red at its import; green with the component). The page tests that kept their baseline
  names (`agentcard-statusdot`, `agents-summary-metricchip`) follow the page, and
  `page-hidden-idle.test.tsx` names the page's one read (`cloudAgent.list`).
- Mutants, each turning a named test red: reading through `readConfigChecked` (the
  unparseable-file case and the source guard), writing the list back after reading it
  (the bytes-and-time case and the source guard), a folder in a row (the key-set and
  no-private-figure cases), `running` reading running (the status case), the sender check
  dropped (the four not-the-app cases), the entry shown for an empty list (six cases),
  copying the shown text instead of the saved text (the three copy cases), and showing
  the saved text unstripped (the shown-text and no-sentence cases).
- `tests/e2e/cloud-agents.spec.ts`: the same two hooks, three tests and fixture bytes; the
  first sees Earlier agents with 2, the second opens the dialog, sees Docs as Completed and
  Nightly tidy as Stopped, opens Nightly tidy and sees "half way", and finds the file byte
  for byte as it was.

### WP1 legacy gate

PR 1 adds no matched path and moves no predicate: the new files and the lines added to
matched files do not name the second assistant. The WP1 legacy gate and
`tests/wp1/traceability.test.ts` run green before and after. The ledger and the manifest
are untouched. The ledger rows PR 2 and PR 3 will need are named in their fragments.

Two rows are green but their `resolvedEvidence` wording is out of date, for the release
owner's settle commit (the lane does not edit the ledger):

- `src/main/ipc/cloud-agent-handlers.ts` (the WP1 ledger file in `tests/wp1/`, rows at :2830-2841)
  says every cloud-agent channel answers fixed values, "an empty list and output". The
  list and the output channels now answer the saved list's rows and one saved output, to
  the app window only.
- `src/renderer/components/CloudAgentsPage.tsx` (the same file, :4453-4463) says the page shows the one
  line "and nothing else", "has no control and asks main for nothing", and cites
  `agents-summary-metricchip.test.tsx` for "no cloud agent request". It now also shows the
  Earlier agents entry (only with saved agents) and asks main for the list.

### ADR-009 note

No adversarial-review pass was run: the beta defers it to the one pre-stable round. Paths
touched that are on the list, for that round:

- IPC and preload: no new channel. `cloudAgent:list` and `cloudAgent:getOutput` now answer
  from the saved list (names, prompts, statuses, errors, and one agent's saved output on
  request) to the app window only (`appWindowSender`), through a read that writes nothing.
  The renderer saw the same data before beta.37 through `config:loadAll`, and still cannot
  load or save the key. What to attack: a sender that is not the app's top frame; an id that
  is not a string; the file as a hostile or oversized input (a list of millions of records, a
  record whose fields are objects, a 512 KB output on every call); a path that makes the read
  write (it should have none).
- The preload bridge type of two methods changed; no implementation line did.
- The renderer draws saved text (a name, a prompt, an output, an error) that came from earlier
  runs of an assistant, so it is untrusted: it is shown as text through `stripSpoofableText`
  (no HTML, no `dangerouslySetInnerHTML`), and copied exactly only on a press.

No `webPreferences`, CSP, PTY argument, credential or keychain, updater, Conductor MCP server
or dependency change. SSH status line blast radius: none of the listed files is edited.
