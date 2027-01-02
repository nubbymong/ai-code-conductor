## 2026-12-17 -- 2.1.3-beta.40, lane STAT40, PR 1: the signals on today's always-shown bar

The approved "Title bar statuses v1" splits into three PRs. This is PR 1: the
signals themselves, on the bar as it is today. Nothing here folds, pins or slides
out (PR 2), and no setup step is added (PR 3).

### What PR 1 does

- **A lost machine is news only while a session runs there.** A tab's own terminal
  now tells the window when it starts to attach again, when it is back and when it
  gave up (`retrying`, `back`, `gaveup`; `src/main/session-helper/helper-pty.ts`
  `sayRetry`, one word per tab and incident). The window keeps one incident per tab
  with one 10 s timer (`src/renderer/lib/linkRetry.ts`): `retrying` that lasts 10 s
  without `back` is Reconnecting, `gaveup` is Unreachable at once. A tab that is
  lost is the only thing that makes a machine Unreachable: its own `gaveup`, or a tab
  whose terminal has ended on a machine whose card says its unreachable is a lost
  link: `linkLost` on the helper card (`helperCards`, `servicesModel.ts`), true when a
  tab gave up its link there (main's note), no holder is linked now, no Check has
  answered since, and a tab of the user's has ended there (`cardSays`, `linkRetry.ts`).
  A Check that failed alone is not a lost link: `reachable` stays false after any
  failed Check and no later link clears it, so a Check that failed in a short drop,
  then a link that came back and a program the user ended later, would have put a red
  Unreachable with Reconnect on the bar for a machine that is well. A card that needs a
  check, a stale read, or This computer failed or not installed is not a lost link
  either, and a tab whose link is up is never named by a card (`back` wins over an
  older read). On This computer the word is Disconnected, the one its own status line
  and toast use. A machine part (name, mark, state) and a session part (its name, or a
  count, with Open, and Reconnect only while Unreachable) lead the app's group
  (`src/renderer/components/MachineOutPart.tsx`). Two machines or more are one part
  ("2 machines", the worst state, the whole story on its hover), so the group never
  grows past Services and Sentinel; the lost parts also shrink with an ellipsis and
  those two are `flex: none` (`styles.css`, `.cap-lost`). Reconnect acts only on a
  tab that is lost, never on one whose link is up, and shows Reconnecting with no
  button until the tab says a word, a Check fails, the tab closes or 60 s pass (one
  guard timeout per press). One press asks main for ONE Check per machine, however
  many lost tabs it names, and every tab of the press waits for that one answer: main
  answers a second Check on a machine at once with machine-busy, which would have
  released the second tab, and run its Restart, before the first Check had ended
  (`reconnectPart`). The machine part is one of the buttons that open
  Services (`aria-expanded`; Escape gives focus back to it, or to the Services part
  when it has gone: the link came back, or a second machine was lost and the part
  became the folded one; `TitleBar.tsx`). A machine with no tab open on it says nothing
  on the bar; its card in Services still says it (a tab puts its machine on the bar
  through `tabMachineKey`, `servicesModel.ts`). A tab that ends during a retry with
  no attach says a word too (`closeRetry`: `back` when it is over, `gaveup` when
  it was replaced), so a remote tab does not stay Reconnecting after its program ended or another
  connection took it. Two cases were added after the merge check (STAT40 PR 2): a tab restarted while
  its machine is down says `gaveup` with the new terminal's number (`fallBack`, nothing started, a retry
  still open), and a machine that ANSWERED and no longer holds the session closes the retry with `back`
  (`lost`; the driver's `answered` flag on its final answer, a holder's own refusal of the attach):
  neither reads Unreachable.
- **Not reporting.** A helper that holds sessions and has stopped reporting reads Not
  reporting on its card, and on the bar while a tab is open there
  (`silentMachines`, `NOT_REPORTING`). A helper from before reports existed still
  reads No report (a known issue), which is a different case.
- **The Services dot no longer beats** for a card that needs you. `cardsNeedingYou`,
  the `data-needs` attribute, its tooltip line, the `.cap-part[data-needs]` CSS (with
  its keyframes, reduced-motion and unfocused lines) and its entry in the window
  motion census (`ASKING_SIGNALS`) are removed: nothing else used them.
- **Slow, on every build.** `slowOf` / `slowReason` (`src/renderer/lib/services-slow.ts`):
  one freeze of 20 000 ms or more, or three of 5 000 ms or more whose ends span at
  most 600 000 ms, holds until 600 000 ms after the last qualifying end. A cause the
  week raised (betas) still says Slow, with the same word. Slow ranks below Down,
  Degraded and Fallback and above Starting. The beta "Froze N s" toast is gone
  (`freeze-toast.ts` and its test deleted; `hang-notice.ts` keeps the last run's
  Not responding). The What's New row Freezes are recorded., which anyone upgrading
  from before beta.34 reads, no longer says that 5 s or more shows Froze on a beta: it
  says every freeze of 2 s or more is logged and listed in Services, Advanced, and a
  slow one makes Services say Slow (`WhatsNewV2Step.tsx`). A press opens Advanced at Freezes today (slow now) or This week
  (a raised cause) without saving the view. A freeze that is slow now is a state, so
  the part keeps saying Slow while Services is open (a raised cause is news, and
  opening Services marks it seen). Freezes today has one Copy report in its header
  (`freezesCopyText`: the listed freezes' reports, newest first), which is where the
  beta toast's Copy report went. The list keeps a freeze for 10 minutes past
  midnight (`FREEZE_CARRY_MS`, equal to the Slow window), so a freeze at 23:58 does
  not stop being Slow at 00:00. Length's column is as wide as This week's (52 px).
- **10 s before Down, Degraded or Fallback** (`WRONG_HOLD_MS`, `holdWrong`,
  `ConductorHealthPill.tsx`): one timeout armed on entering the wrong state and
  cleared on leaving. Starting and Restarting never wait.
- **app.log says each change of a service's state once**
  (`serviceStateChanges`, `createServiceStateLog`, called from the one diagnostics
  push in `src/main/index.ts`): `[services] <id>: <from> -> <to>`, service id and
  two state words only.
- **Keepers.** This computer's card in Services names the tabs its helper keeps
  that no app is attached to (`keptSessions`, `servicesModel.ts`): only a held
  session a tab has (`tabOpen`; one a crash left, which the helper is ending, is not
  a tab it keeps), up to three on the card ("Kept: A, B, C"), a count beyond that
  with the names one to a line in its fold. A name is whole in the model (the card's
  CSS draws the ellipsis; only a name over 200 characters is cut), the list holds
  200 and the count on the card is of all of them. From the held sessions the card
  already reads, so there is no new poll.
  A machine you added has no names to read (its sessions come from the Machines
  page's own read), so its card says nothing of keepers; reading them there would
  need a new read, which is not in this PR.

### Defaults taken

- 10 s for both the link wait and the wrong-state wait (one constant each).
- The thresholds above, from the approved design; the end time of a freeze (at + ms),
  not its start, decides the window.
- Starting and Restarting still show at once on the always-shown bar.
- A card never makes a machine Unreachable on its own: only a tab that is lost does (its
  own `gaveup`, or an ended tab on a machine whose card says its unreachable is a lost
  link, `linkLost`). A card that is unreachable only because its last Check failed, that
  needs a check or has failed says so in Services only. Not reporting is for the
  silent-helper case.
- Two machines or more in trouble at once fold into ONE part, "2 machines", the worst
  state of them, the whole story on its hover. The approved mockup shows one machine; this
  is the default taken so that the group never grows past Services and Sentinel when a
  dropped network loses every machine together.
- This computer's Unreachable reads Disconnected. The approved mockup has no word for it:
  it is the word its own status line and toast use, and a computer is not unreachable from
  itself.
- A local tab whose holder is gone restarts by itself, so `helper-pty.ts` says no
  `gaveup` for it (a local terminal has nothing to give up); only a machine added
  over SSH says it. Reconnect on This computer attaches the kept session again
  (`reconnectHeldTab`); on a machine it is its Check, then the tab's Restart.

### Behaviour changes, each with its own red commit

- A machine that needs a check, with no tab open, no longer makes the dot beat
  (`efd597ca8` red, `d4b158077` green).
- A stable build lists Freezes today and says Slow; the beta toast is gone
  (`18ee0a5f3`, `516676f83`). The diagnostics push therefore carries the freeze list
  (`what`, `report`) on every build.
- app.log lists service state changes (`4ca302aae`, `8fb1220f3`).
- Down, Degraded and Fallback wait 10 s (`1c2fa2fb0`, `a66a98f9b`).

### The recheck's findings, taken at the merge into beta.40

The recheck of the lane left one major (the CI gate only), four minor and one nit. Each was taken in the
commits after the merge, red first where a test can show it:

- **The CI gate (major).** The fix round changed `ci.yml`, and no single lane run was green on the tip:
  the last failed only Test part 3 of 4 (windows-2025), two process-start timeouts in host tests whose
  imports the lane does not change. No code change; the one dispatch of the merge, on the merged tip with
  all three inputs (Windows tests, Snap e2e, remote helper e2e), is the run it asks for.
- **A failed Check alone is not a lost link.** The helper card carries `linkLost`, and a card counts for
  the bar only on it; the test that pinned the wrong reading was rebuilt on a lost link.
- **One Check per machine per press.** `reconnectPart` shares one answer per device id between the tabs of
  a press.
- **The What's New row Freezes are recorded.** Says what ships (Slow, listed in Services, Advanced), not a
  Froze toast that is gone.
- **Escape after the opener has gone.** Focus goes to the Services part when the machine part that opened
  Services is no longer on the bar.
- **The leftovers.** `machinesWithTabs` (read only by its test) is deleted, a comment in the session
  helper names the field it meant, and the fold to "2 machines" and the word Disconnected are under
  Defaults taken.

### Deviations

- `tests/unit/preload-link-retry.test.ts` sits beside `preload-held-link.test.ts`,
  because `tests/unit/preload/` does not exist.
- The machine part's mark uses `.cap-machine-mark`: `.cap-mark` is Sentinel's.
- The Services Slow and This week shots are in `tests/e2e/services-sentinel-v4.spec.ts`
  (dark and light); they come from the Snap e2e run.
- The Snap job has no second machine, so the width is measured with stand-in nodes cloned
  from the real part into the real capsule: one part with the longest names (all of its
  parts must be whole), the part twice (what the bar drew before it folded; only Services
  and Sentinel are held there, since the app no longer draws it) and the fold;
  the part's states are those a tab on this computer is in, sent as main sends them
  (a held link, retry words with a terminal number no real terminal reaches, a silent
  helper report). Real remote machines are the live matrix's, not this job's.

### ADR-009 note (betas skip the adversarial pass)

Touches IPC and preload, so a reviewer should read these, not take them on trust:
a new channel `pty:linkRetry`, main to window only (`ipc-channels.ts`), sent to the app
window only (`pty-handlers.ts`); the preload reader (`onLinkRetry`) accepts a session id
of 1 to 200 characters, a terminal number of 0 or more and one of three words, and drops
anything else (`readLinkRetryWord`, `src/shared/link-retry.ts`). The emitter sends the
tab id, a number and a word, nothing from the terminal. No new invoke, no window-to-main
path, no PTY argv, credential, updater or webPreferences change. The review round adds
no channel: `closeRetry` says one more of the same three words, and a remote
Reconnect press goes through the existing Check door. One thing to check by
eye: the diagnostics push now carries the freeze list on stable builds, so `what` and
`report` must hold no path with a user name and no secret. The app.log line is a service
id and two state words.

### What PR 1 leaves

- **PR 2:** the slide-out (groups slide out only for news), pins, the button, the fly-out.
  Its fold must not slide out for Starting or Restarting. `useHelperCards` is still
  mounted in the pill for its poll and for `useLatestHelperCards`; PR 2 lifts it.
- **PR 3:** the setup step, and the Setup page's default and Sentinel-seen defaults.

### The Windows installer probe's wait for the window, read at the merge into beta.40

`tests/unit/main/installer-nsis-behaviour.test.ts` starts a copy of the probe app and waits 10 s for its window
(`startCopy`, the line that expects "the window is up"). That wait was lost in two earlier CI runs
(49468174757 and 50080041064). The dispatch of this merge, run 50108092195 on tip c56c0db7f with the Windows
unit suite, Snap e2e and the remote helper e2e legs on, is the next reading: the file passed on both Windows
runners (114 of 114 tests; windows-2025 in 155.0 s and windows-11-arm in 195.9 s, both in test part 2 of 4), and
the other Windows test parts, the Windows build and native tests, Snap e2e and the six remote helper e2e legs
were green. One green reading does not show that 10 s is long enough: the wait was lost twice before and is
not changed here. If the case is lost again, the answer is a longer wait in `startCopy`, in its own commit,
with the reason, not a re-run.
