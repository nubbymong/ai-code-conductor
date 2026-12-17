## 2026-12-17 -- 2.1.3-beta.40, lane STAT40, PR 2: the fold

The approved "Title bar statuses v1" (owner, 16 December 2026) is three PRs. PR 1 made
the signals; this is PR 2, the fold (ADR-060). The setup step and the Settings row are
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
- **Guided tour** stops at the button, after Settings and before Help
  (`GuidedTour.tsx`, `data-tour="statuses"`).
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
2. **A fall back that starts nothing says it gave up** (`helper-pty.ts` `fallBack`): the
   word `gaveup` is sent when nothing started, so the part is not left reading Reconnecting.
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

### Defaults taken

- A **Sentinel breaking finding on an install with an empty seen set slides out once** after
  the update, then goes back when Sentinel is opened.
- Pins are per group id; a group with no pin of its own follows `'*'`.
- **Setup page**: nothing in PR 2; PR 3 adds the step. A hydrate that is not told which
  kind of install this is does not migrate, and an absent pin reads as hidden.
- The seen set lives in app meta, not settings, so a settings export does not carry it.

### ADR-009 note (betas skip the adversarial pass)

No path of the table is expected here. The main-side edits are the findings' one-line
flag in `remote-helper/session.ts` and `helper-pty.ts` (the link-retry word sent to the
window: a tab id, a number and one of three words, as PR 1), not a new channel, argument
or credential path. Pins persist through the existing `updateSettings`; the seen set through
the existing app meta save. No IPC, preload, MCP, PTY argv, credential, updater or
`webPreferences` change. No adversarial pass run.

### What PR 2 leaves for PR 3

The setup step `statuses` (`sinceVersion` `'2.1.3-beta.40'`, `StatusesStep.tsx`), which asks
a new install, and the Settings row that says the same; both read and write `statusPins`.
The mockup question for that page goes to the shot review there.
