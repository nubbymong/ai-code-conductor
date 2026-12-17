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
  without `back` is Reconnecting, `gaveup` is Unreachable at once. A machine part
  (name, mark, state) and a session part (its name, or a count, with Open, and
  Reconnect only while Unreachable) lead the app's group
  (`src/renderer/components/MachineOutPart.tsx`). A machine with no tab open on it
  says nothing on the bar; its card in Services still says it
  (`machinesWithTabs`, `servicesModel.ts`).
- **Not reporting.** A helper that holds sessions and gave no report reads Not
  reporting on its card, and on the bar while a tab is open there
  (`silentMachines`, `NOT_REPORTING`).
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
  Not responding). A press opens Advanced at Freezes today (slow now) or This week
  (a raised cause) without saving the view.
- **10 s before Down, Degraded or Fallback** (`WRONG_HOLD_MS`, `holdWrong`,
  `ConductorHealthPill.tsx`): one timeout armed on entering the wrong state and
  cleared on leaving. Starting and Restarting never wait.
- **app.log says each change of a service's state once**
  (`serviceStateChanges`, `createServiceStateLog`, called from the one diagnostics
  push in `src/main/index.ts`): `[services] <id>: <from> -> <to>`, service id and
  two state words only.
- **Keepers.** This computer's card in Services names the tabs its helper keeps
  that no app is attached to (`keptNames`, `servicesModel.ts`): up to three on the
  card ("Kept: A, B, C"), a count beyond that with the names one to a line in its
  fold. From the held sessions the card already reads, so there is no new poll.
  A machine you added has no names to read (its sessions come from the Machines
  page's own read), so its card says nothing of keepers; reading them there would
  need a new read, which is not in this PR.

### Defaults taken

- 10 s for both the link wait and the wrong-state wait (one constant each).
- The thresholds above, from the approved design; the end time of a freeze (at + ms),
  not its start, decides the window.
- Starting and Restarting still show at once on the always-shown bar.
- A card whose state needs you and that has a tab open there reads Unreachable on the
  bar; Not reporting only for the silent-helper case.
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

### Deviations

- `tests/unit/preload-link-retry.test.ts` sits beside `preload-held-link.test.ts`,
  because `tests/unit/preload/` does not exist.
- The machine part's mark uses `.cap-machine-mark`: `.cap-mark` is Sentinel's.
- The Services Slow and This week shots are in `tests/e2e/services-sentinel-v4.spec.ts`
  (dark and light); they come from the Snap e2e run.
- The toast's Copy report for a freeze went with the toast. Freezes today has no Copy;
  the copy now says to send the lines of freezes.jsonl (Open logs). A Copy on that
  list is a PR 2 candidate.

### ADR-009 note (betas skip the adversarial pass)

Touches IPC and preload, so a reviewer should read these, not take them on trust:
a new channel `pty:linkRetry`, main to window only (`ipc-channels.ts`), sent to the app
window only (`pty-handlers.ts`); the preload reader (`onLinkRetry`) accepts a session id
of 1 to 200 characters, a terminal number of 0 or more and one of three words, and drops
anything else (`readLinkRetryWord`, `src/shared/link-retry.ts`). The emitter sends the
tab id, a number and a word, nothing from the terminal. No new invoke, no window-to-main
path, no PTY argv, credential, updater or webPreferences change. One thing to check by
eye: the diagnostics push now carries the freeze list on stable builds, so `what` and
`report` must hold no path with a user name and no secret. The app.log line is a service
id and two state words.

### What PR 1 leaves

- **PR 2:** the fold (groups slide out only for news), pins, the button, the fly-out.
  Its fold must not slide out for Starting or Restarting. `useHelperCards` is still
  mounted in the pill for its poll and for `useLatestHelperCards`; PR 2 lifts it.
- **PR 3:** the setup step, and the Setup page's default and Sentinel-seen defaults.
