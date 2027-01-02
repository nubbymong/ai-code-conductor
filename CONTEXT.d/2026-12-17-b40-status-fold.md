## 2026-12-17 -- 2.1.3-beta.40, lane STAT40, PR 2: the fold

The approved "Title bar statuses v1" (owner, 16 December 2026) is three PRs. PR 1 made
the signals; this is PR 2, the fold (ADR-062). The setup step and the Settings row are
PR 3.

### What PR 2 does

- **One Statuses button** just left of the theme toggle (`components/statuses/StatusesButton.tsx`,
  `TitleBar.tsx`): a dot in the worst state still inside and a caret. It opens a fly-out
  (`StatusFlyout.tsx`) with a row and a pin for each group (`StatusPin.tsx`); a group is
  the app's own (`aicc`) and each assistant that is on. Not mounted while closed.
- **Pins** (`AppSettings.statusPins`, `lib/titleStatus.ts` `isPinned`): a pinned group is on
  the bar as today; an unpinned group's part slides out for news and goes back when it
  clears. Never a toast. News: T1 machine parts only with a tab open there; T2 Services
  Down, Degraded or Fallback after a 10 s hold; T3 Slow; T4 a provider's status page not
  operational (only while the provider is on); T5 a new breaking Sentinel finding or a
  check that could not run.
- **First start decides the pins once** (`settingsStore.ts` `migrateStatusPins`,
  `configHydration.ts`): an install that has run a build before (app meta
  `lastSeenVersion` is text) gets `{'*': true}`, a new install `{'*': false}`; saved pins
  are kept; a hydrate that is not told does not migrate.
- **Sentinel's seen set** (`lib/sentinel-news.ts`, `sentinelStore.ts` `markSeen`,
  `appMetaStore.ts` `sentinelSeen`, the newest 200): opening Sentinel marks every key that
  counts; a push marks nothing.
- **One subscriber, no new polling** (`components/statuses/useTitleStatusFeed.ts`,
  `stores/titleStatusStore.ts`): what `ConductorHealthPill` read where it drew (the
  diagnostics subscription, the helper cards and their one interval, the last hang notice,
  the link-retry listener, the T2 and Slow timers) moved to one null-rendering feed
  mounted in the title bar; the pill reads the store. The provider status
  (`StatusPill` and its constants, moved to `components/statuses/StatusPill.tsx`) stays
  the title bar's own state: a store selector for it added a commit per first push.
  The machine part's summary is `useMachineParts`.
- **Moved from where PR 1 left them**: `ConductorHealthPill.tsx` subscriptions, timers and
  the helper-cards interval to the feed; `TitleBar.tsx` `StatusPill` and its tone and word
  helpers to `statuses/StatusPill.tsx`; the machine parts hook to `statuses/useMachineParts.ts`;
  the providers are built as `ProviderSpec` data (`statuses/ProviderCap.tsx`), so the fold
  names no provider.
- **Accessibility**: the button names its popup and its state; pins are `aria-pressed`;
  Escape closes and gives focus back; one live region says each incident once; every
  duration is the app's `--m`.
- **Measured** (`title-bar-statuses-idle.test.tsx`, the same fixture on the unfolded bar
  and on this one, folded and pinned alike): timers after mount 2, after thirty minutes 1
  (unchanged); reads helper 31, machine status 31, machines list 11, provider status 1,
  Sentinel state 1 (unchanged); commits for twenty diagnostics pushes 40 to 20, for five provider pushes 5, for five Sentinel pushes 5.
- **Guided tour** stops at the button, after Help (the plan's place: the rail's steps first, then
  the title bar, then the hand-off; `GuidedTour.tsx`, `data-tour="statuses"`).
- **The built-app check** is `tests/e2e/title-bar-statuses.spec.ts`, a step of the
  dispatched Snap e2e job (`ci.yml`): the fold at rest, the fly-out, a pin saved and put
  back, a provider not operational, a breaking finding sliding Sentinel out and opening
  it marking it seen, the keyboard path; shots at 1600 and 1280.

### Behaviour changes, each with its own red commit

The four findings of the merge check, before the fold, each red then green (and a fifth and a sixth,
found by the first run of the built-app check):

1. **A link that was answered is not retried again** (`helper-pty.ts` `connectAnswered`,
   `attachRefused`, `lost(why, answered)`; `remote-helper/session.ts` `FinalError.answered`,
   the one line this PR changes there): a final answer from the machine, or a holder that
   refuses an attach, says `back`, not `retrying`.
2. **A fall back that starts nothing says it gave up, unless the machine answered**
   (`helper-pty.ts` `fallBack`): the word `gaveup` is sent when nothing started and the
   machine did not answer, so the part is not left reading Reconnecting. A retry the machine
   answered closes with `back`, never `gaveup` (except the two named limits below, the only ones left),
   and a retry nothing answered closes with `gaveup`,
   never `back`: which one is decided where each error is THROWN (the third review round below), not
   by the class of the error.
3. **A lost link needs a tab of the user's that ended there** (`servicesModel.ts` `linkLost`).
4. **The docs of the above** (changelog, app knowledge, `linkRetry.ts`, the PR 1 fragment's
   sentence) say what the code does.

5. **A part that slid out and was pressed stays out while its overlay is open**
   (`TitleBar.tsx` `servicesHeld`, `sentinelHeld`; red in
   `tests/unit/renderer/statuses-held-part.test.tsx`). Opening Services marks its raised
   causes seen and opening Sentinel marks its findings seen, so the news that brought a part
   out is gone as its overlay opens, and the part shut from under it: the button that closes
   the overlay, and the one it stands under. The first run of the built-app check found it (a
   second press on the Sentinel part waited for a part that was gone). Whether a part was out
   is what it was while its overlay was closed; it goes back when the overlay closes, and a
   part that was shut when its overlay opened (from the fly-out, or an assistant's mark) is not
   pulled out.

6. **A fly-out row shows its group's parts that are inside** (`statuses/ProviderCap.tsx`
   `ProviderParts`, red in `statuses-flyout.test.tsx`). In the fly-out each part was shut in its
   row exactly when it was not on the bar, the wrong way round, so the assistants' rows showed a
   logo and a pin and no parts. The shots of the built-app check showed it. A part that is on the
   bar is shut in its row; the others show as they are.

Also, with no change in behaviour: the live region's test now watches the region's parent,
so a region rebuilt on every render is caught (the mutant fails it); the provider ids are
built from their harness, so no onboarding-step literal enters `TitleBar.tsx` (the
legacy provider gate).

### The review round (an independent quality and UX review of the 30 commits, each finding fixed or answered)

Each fix has a red commit before it (the log of the red run is kept with the lane's notes) and, for
the ones that guard behaviour already right, a mutant that the test kills.

- **A refused container no longer reads `gaveup`** (`helper-pty.ts` `fallBack`, `session.ts`
  `refuseContainer`; `helper-pty-link-retry.test.ts`): see item 2 above.
- **The fly-out row carries Sentinel's count** (`HarnessMark.tsx` `testId` and `shut`,
  `ProviderCap.tsx`, `TitleBar.tsx`): inside while the group is folded, on the bar while it is
  out (each thing in one place; a group on the bar by news only shuts it in its row, a small step
  from "while not pinned"). Ids follow the mockup: `status-<assistant>-<code|ai|api|cli>` for a
  part, `status-bar-...` for the bar's copy, `data-ux-id` on the logo, the mark, the pin and the
  parts. The row has the group's hover (`title`).
- **Focus goes back to something that is on the page** (`TitleBar.tsx` `servicesReturn`,
  `sentinelReturn`, `noteSentinelOpener`; `data-opens="sentinel"` on the Sentinel part and the
  counts): Escape in Services or Sentinel gives focus to what opened it while that is on the page
  and stays on the bar, else the part while it stays, else the Statuses button. A part that is
  about to fold as the overlay closes (pinned no, news gone) is never the target; one opened from
  the fly-out goes to the button.
- **The live region says what is new, once per part** (`useAnnouncer.ts`, `titleStatus.ts`
  `announcementsOf`): a line is rendered anew (`key`) when an incident that cleared comes back;
  the text is cleared when nothing it named is news; each part is named (`Claude Code Partial`,
  never three `Claude Partial`).
- **Tones**: the Statuses button is grey until Services has been read (`isServicesUnread`), not green;
  a provider part whose status page is unread is `off`. (Sentinel's `void` was made red here; the third
  review round below makes it red for a check that could not run only.)
- **A provider that is on has its row and pin before its status page is read**; the bar waits for
  the first read (`provider.readAt === null` draws no cap).
- **Keyboard**: Escape on the Statuses button closes the fly-out; focus leaving the button to
  somewhere outside the fly-out closes it (`StatusesButton` `onEscape`, `onLeave`).
- **The pin keeps one name**, `Pin <group>`, and `aria-pressed` carries the state (the title says
  Pin or Unpin). The brief's wording was a label that flips; the approved mockup
  (`STATUS/mockup-v1-src`, `build.py` and `page.js`) names it once and sets only `aria-pressed`
  and the title, and a name that changes with the state read as two controls. Followed the mockup.
- **Opening Sentinel marks only the assistants in use** (`sentinelCountingKeys` takes the
  assistants it counts; `sentinelStore.inUse`, set by the title bar's feed, `null` until then: every
  assistant, as before): a finding of an assistant that is off stays news until it is turned on.
- **Tests that could not fail now can** (`statuses-flyout.test.tsx`, mutants M1 to M3 killed): the
  "only waiting" case runs on the real card with fake timers; a lost link followed by a failed Check
  keeps its part; a tab restarted while the machine is down ends Unreachable with Reconnect.
- **The user-facing sweep**: the Services, Sentinel, count and Tokenomics tips, the Sentinel card and
  the Feature Guide say where each is while the bar is folded (the Statuses list); the changelog
  line that put the seen list "in the app's settings file" (it is the app's own record) now says it
  is remembered across restarts, the newest 200; `CHANGELOG.md` regenerated.
- **Built-app check**: the pin names, the fly-out with a finding present (dark at each width, light at
  1600), Services pressed in the fly-out with Escape giving focus back. The lost-machine shots of
  `services-sentinel-v4.spec.ts` (the step before it; it needs tabs and a helper's links) are of the
  PINNED bar: that spec's app starts as an upgrader (the seed writes `lastSeenVersion`, which the
  app reads as one, so it migrates to `{'*': true}`). Wrongly called folded in the first review
  round; corrected in the third, which adds the folded one (below).

### The third review round (a recheck and an escalated review of the second; each finding fixed, and its class searched)

**The answered flag is decided where an error is thrown.** The second round read `answered` off
whatever error a start threw, and the errors did not agree. `FinalError` always said it (so a
tab on an account, restarted while its machine was down, closed its retry with `back`: a false
all-clear, and merge-check item 2 undone for every remote tab on an account); a start's own
failures (`failWith`) never did (so a launcher that refused, on a machine that answered, still
turned the bar red). `fallBack` is unchanged. Red through the REAL `RemoteHelperPty`
(`tests/unit/remote-helper/link-retry-start-words.test.ts`, 11 red on the tip, 55 of 55 green
after) and `helper-pty-link-retry.test.ts`.

How the class was searched: every `new FinalError`, `new NothingStartedError`, `failWith` and
`refuseContainer` call in `remote-helper/session.ts`, every `fallBack` call in `helper-pty.ts`
(grep, then read the line above each), and each thrower they call (`prepareAccountFolder`,
`readHostForStart`, `launchFailure`, `readMachineAccounts`); the recheck of the third round then read every
`giveUp` and every catch of `attach` as well, and found the two sites below that the first pass of `fallBack`
calls missed. The rule each site follows: `answered`
is true only where an exec of THIS start reached the machine and got its answer (a refusal of its
own, a result the app declines), or where the app decided AFTER such an answer; false where
nothing reached it (no route, no read, no answer) and where the app decided before it asked.

| Site | Decision |
| --- | --- |
| `FinalError` (session.ts) | takes `answered` from its caller; default true for the bridge's and the holder's final answers (`connectOnce`, the exit-3 gone, a session kept until it is ended) |
| `refuseForAccount` | `this.accountsAnswered`: the accounts read's own `ok`; false for a stopped account (the machine is not read) |
| `failWith` | takes `answered`, default false |
| `bindAccount`: account no longer on this computer | false (decided before asking) |
| `bindAccount`: folder elsewhere (3 words), folder could not be made | true when the script refused (`refused`), false for no route or no answer |
| `bindAccount`: own sign-in, no launch | true (after the read answered) |
| `launchWithReads`: the host files read | true when the machine's script refused (`host-reads.ts` flags that one throw); false for no route or no answer |
| `launchWithReads`: the five checks after the read | true (the read answered) |
| `refreshAccountFolder` | true when the folder is gone or the script refused |
| `writeFiles` | true when the `files` script refused; false for no route, no answer, or an error |
| `startHolder`: could not be reached | false |
| `startHolder`: the launcher's hash or refusal | true; its silence (`noAnswer`) false |
| `startHolder`: a session still runs, a holder could not start, a record that does not read, another kind, a job reading that disagrees, no holder at the end | true (the exec ran), except a hold with no exit code (killed here) |
| `refuseContainer` | true; false for a step that ended with `LOST_EXIT_CODE` (the link dropped) |
| `openContainerTab`: `c.open()` returned a reason | true (it answers a reason by contract); a throw is a plain error, false |
| `HelperPty.runLaunch`: the holder refused the launch | `attachRefused(err)`: a code of the holder's own |
| `HelperPty.attach`, mode `adopt` (a Persistent tab's Restart taking the kept session over): the attach failed | `attachRefused(err)`, passed with the error (it passed none before, so a holder's refusal, its session ended, read as unanswered): a code of the holder's own says `back`; a dropped link or no reply says `gaveup` |
| `HelperPty.attach`, mode `launch` (the first attach of a started terminal): the attach failed on a live connection | `endOpenRetry(attachRefused(err))` (it said no word before, and the retry an earlier terminal opened stayed open with no button): `back` for a code of the holder's own, `gaveup` for a drop or no reply; nothing while no retry is open for the tab |
| `StepNotRun` (a step that never ran) | said nothing; now `gaveup` while a retry is open for the tab (`sayRetryGaveUp`, a number of its own) |

**The rule for a terminal that ends with no attach** (`endOpenRetry`, used by `fallBack` and by the launch's first
attach): while a retry is still open for its tab, it says `back` where the machine ANSWERED (and the terminal is not
closing), `gaveup` where nothing answered, with its own number; no word while no retry is open. Mode `again` already
had its own (`lost(why, attachRefused(err))`, and `waitForReconnect` for a holder that did not answer).

**Two named limits** (each says `gaveup`, as before the second round, which is the safe word; they are the only cases
left that this fragment names where a machine that answered can read Unreachable; a terminal another connection took
also says `gaveup`, by design: nothing attaches it again on its own):
an accounts read the machine ANSWERED with a refusal of its own (`host-accounts.ts`
`runAccountsRead`'s `did not read its accounts`) has no flag to carry: `HostMachineAccounts` holds
`ok` and `why` only, and the flag would widen a shared type; and a step that never ran because the
machine REFUSED its own hold (`StepNotRun` does not say why the step never ran): the ruling says
`gaveup`. Neither can say `back` while the machine is down.

**Title bar.** A check that has not been made yet (no record, or none with a time) is the grey
waiting dot, not red: `SentinelNow.failed`, worked out from the loss itself
(`sentinelCheckFailed`), is what makes `void` red. The part and the button say one tone: a failed
check is red in the fly-out for as long as it stands. A PINNED bar draws a failed check as the
ring it always drew (red is for the part that slid out of a folded bar). Escape gives focus to
nothing that is shut (`data-off`, `aria-hidden`, `inert`): a count with nothing to say falls
to the Sentinel part, else the Statuses button.

**Built-app check.** `services-sentinel-v4.spec.ts` has a last test that folds the bar (every
pin pressed off in the fly-out, asserted) and shoots the lost-session part, dark and light at
1600 and 1280 (`statuses-lost-folded-bar-*.png`). Whether the app's group is shut before the
loss, and whether Services and Sentinel are folded beside the part, are READ into the readings
file and not asserted: the runner's own Sentinel may hold a failed check (news), which holds the
group out. The two sentences that called the pinned shots folded are corrected.
The new test adds 90 s to the Snap job's slots, so `ci.yml`'s job bound read 155, 188 and 202 minutes on
this lane (was 154, 186, 201; a ceiling, and the guard `snap-e2e-job.test.ts` reads it from the specs: red
first, then the one-line bound). Merged into beta.40 beside the Logs shots (113 minutes of checks, 158, 191
and 205), the checks are 114.5 minutes and the bound reads **160, 192 and 207**, recomputed by the guard's
own rule. The lane's one step pair (the title bar statuses shots) is kept beside the Logs shots; no input or
job changed in `ci.yml`.

### Defaults taken

- A **Sentinel breaking finding on an install with an empty seen set slides out once** after
  the update, then goes back when Sentinel is opened.
- Pins are per group id; a group with no pin of its own follows `'*'`.
- **Setup page**: nothing in PR 2; PR 3 adds the step. A hydrate that is not told which
  kind of install this is does not migrate, and an absent pin reads as hidden. An install that
  is updated already holds `{'*': true}` from PR 2's migration, so PR 3 cannot tell an upgrader
  who has not chosen from one who has: it asks every upgrader once (their pins stay until they
  answer), and shows a new install the page with Hidden chosen.
- The seen set lives in app meta, not settings, so a settings export does not carry it.

### ADR-009 note (betas skip the adversarial pass)

No path of the table is expected here. The main-side edits are the answered flag in
`remote-helper/session.ts` (`FinalError`, `failWith`, `refuseContainer`, each told by its caller; one
more call into `helper-pty.ts`), one flagged throw in `remote-helper/host-reads.ts`, and
`helper-pty.ts` (the link-retry word sent to the
window: a tab id, a number and one of three words, as PR 1, and one more exported function that
sends the same three-field word), not a new channel, argument
or credential path. None of the three is an SSH blast-radius file. Pins persist through the existing `updateSettings`; the seen set through
the existing app meta save. No IPC, preload, MCP, PTY argv, credential, updater or
`webPreferences` change. No adversarial pass run.

### What PR 2 leaves for PR 3

The setup step `statuses` (`sinceVersion` `'2.1.3-beta.40'`, `StatusesStep.tsx`), which asks
a new install, and the Settings row that says the same; both read and write `statusPins`.
The mockup question for that page goes to the shot review there.
