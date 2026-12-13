## 2026-12-12 -- beta.37 lane CLOUDRET: cloud agents is retired in 2.1.3, replaced in 2.2

Lane CLOUDRET (branch feat/b37-cloud-agents-retire, base eed218ba6). The owner's call, 12 Dec
2026: cloud agents is to be replaced in 2.2 with new features; rather than remove it outright,
its page stays and says so. From this beta the Cloud Agents page shows one line, "Cloud agents
is being replaced in 2.2 with new features.", main starts no cloud agent, and the saved agents
(cloud-agents.json) are kept byte for byte for 2.2 to take over.

### Premise, re-checked at the base

- src/main/ipc/cloud-agent-handlers.ts:83-84 loaded the saved list at start and swept it: an
  agent a quit left running was marked failed and the list saved back over the file.
- src/main/index.ts:556 read the list again, and swept it again, when first-run setup moved the
  settings folder.
- src/renderer/utils/configHydration.ts:504-505 hydrated the list into the renderer's store,
  which the rail counts for its "N agents running".
- The page (src/renderer/components/CloudAgentsPage.tsx) held the list, the New agent dialog,
  Stop, Retry, Remove and Clear done.

### What changed

1. Main (src/main/ipc/cloud-agent-handlers.ts): the seven cloudAgent:* channels stay
   registered, so the page's store gets an answer rather than a missing-handler error, and
   none of them reaches the manager. Dispatch and retry answer { rejected: <the words> };
   remove and clear finished change nothing and answer the same words; stop answers false; the
   list is empty and an output is ''. Registering them loads nothing, sweeps nothing and arms
   no timer. The handler takes no window getter any more (index.ts follows). The words live in
   src/shared/cloud-agents-retired.ts, for main and the page.
2. The page: one line in the stage colour, no control, no agent, no request to main.
3. The data: index.ts no longer reloads and sweeps the list when the settings folder moves
   (followResourcesDirectoryChanges() takes no callback), and the boot hydration no longer
   loads it, as with the Agent Library's keys (#443). Nothing in the app shows or counts an
   agent, one a quit left running included, and nothing writes the file.
4. The sweep: app-knowledge (the rail's pages section says the feature is being replaced in
   2.2, that nothing starts, that an agent running at the update is not resumed and that saved
   agents are kept; its use instructions and its mentions in the account, provider and sandbox
   notes are gone), the cloud agents tip, the Feature Guide card (26 -> 25 cards) and the
   Settings card's old skip-permissions bullet, the tour's rail card, README (bullet reworded,
   the one-provider list and the architecture line drop it), and one 2.1.3-beta.37 changelog
   line (CHANGELOG.md regenerated).

### Kept, unreached, for 2.2

src/main/cloud-agent-manager.ts, the New agent dialog, the store's actions and its listener
function (setupCloudAgentListener, no longer called), the onboarding hub, the preload's
cloudAgent bridge and its types, the provider-in-use agent counters (always 0 now), the
settings flag for the old page's first-run banner, and followResourcesDirectoryChanges'
optional afterMove callback (a general hook, now with no production caller; its test is
host-quarantined) are unchanged and no longer reached. A source test pins that no file of main's but the
manager's own calls its start-up (load, sweep, reload) or a call that starts or changes an
agent. Quit still calls killAllAgents and stopBackgroundAgentRuns, which find nothing running
now. Deleting the manager now would rewrite the baseline test files the WP1.33 inventory
tracks (tests/unit/cloud-agent-manager.test.ts and others); 2.2 replaces or removes it. The
spawn-site inventory is unchanged, as no spawn site was removed.

### Tests (red first)

Commit 1 added them red on the old code (19 of 20 red: the IPC answers, the start-up run of
the manager's load and sweep, the saved list rewritten with the running agent marked failed,
the page's controls and agents, its listener calls, the hydration, and the wiring read):
tests/unit/main/cloud-agent-dispatch-ipc.test.ts (rewritten: the request schema it tested went
with the start path) and, for the page, tests/unit/renderer/agentcard-statusdot.test.tsx,
cloudagents-status-colors.test.ts and agents-summary-metricchip.test.tsx. Those three keep
their names because the WP1.33 baseline inventory lists them; what they tested went with the
page. The saved list is a fixture held in memory; no real settings folder is read. The e2e
spec tests/e2e/cloud-agents.spec.ts (also a baseline file) now seeds an isolated data dir
with a saved list and pins the retired page. It has never run: it is not in CI's e2e list,
the dispatches this lane makes run no e2e job, and the app is never launched on the host.
The unit test and the source reads cover the same ground; the aggregate PR should say the
spec is unproven until an e2e job runs it.

### WP1 manifest (for the ledger's owner)

The lane's tree moves the manifest from pathDigest 1310bd80 (1295 paths) to 2baa8674 (1293):
src/main/ipc/cloud-agent-handlers.ts [P05,P07,P14] and
src/renderer/components/CloudAgentsPage.tsx [P05,P11] no longer match, and
tests/e2e/cloud-agents.spec.ts goes from [P05,P13] to [P13]. The base was already drifted
(an unmatched src/main/account-web/private-window.ts); the ledger and the committed manifest
are left to their owner.

### Security-sensitive touches (for the ADR-009 round before stable)

- IPC, src/main/ipc/cloud-agent-handlers.ts: the seven cloudAgent:* channels answer fixed
  values, read no argument and call nothing. No channel is added, the preload is unchanged,
  and no argv, credential, updater or webPreferences path is touched. The surface only shrinks.
- IPC boundary, src/main/config-manager.ts (review round): cloudAgents joins a new
  RETIRED_CONFIG_KEYS set and leaves RENDERER_CONFIG_KEYS, so config:loadAll no longer
  reads or hands over the saved list and config:save refuses it from the renderer. One key
  fewer each way; no channel, argument or caller added.

### Review round (13 Dec)

An independent review found surfaces and wiring the first pass left. Fixed, each with a
test that was red first on the lane tip 54065d4bb:

- The second provider's upgrade-only showcase page and the 2.1.1 What's New item no longer
  name cloud agents (the item now names two features, not three), and the second
  provider's Insights prompt no longer lists it among the features a report may suggest.
- docs/USER_GUIDE.md drops it from what keeps a provider in use, the Claude-off list, the
  second provider's sandbox known issue and the README pointer list, and says in one line
  that it is being replaced in 2.2. PRIVACY.md says no cloud agent runs in this version
  (its "Last updated" line left as the beta.34 change left it; a test pins it).
- scripts/capture-training-screenshots.ts no longer seeds demo agents into
  cloud-agents.json or captures the page; the feature request form's area reads "Cloud
  Agents (being replaced in 2.2)".
- The renderer no longer listens for agents at start, the sidebar no longer counts them and
  the rail's button has no running count, dot or tint; opening the page records no feature
  use, and the old usage row is pruned.
- config:loadAll no longer reads the saved list (an unreadable copy used to lock every
  config write for the launch) and config:save refuses it; see the IPC note above.
- The start-up test's timer half is named a forward guard: it was not red before.

The WP1 manifest is unchanged by this round (still 2baa8674, 1293 paths).

### Open

- The WP1 legacy gate stays red until the ledger's owner reconciles the moves above and the
  base's own drift.
- The lane lowers the shared provider-name ceilings (tests/wp1/provider-name-ceilings.json,
  the ratchet test's TOTAL): when another beta.37 lane lowers the same counts, the totals
  are recomputed from the merged files at the aggregate merge.
- tests/e2e/cloud-agents.spec.ts has never run (see Tests).
