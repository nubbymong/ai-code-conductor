## 2026-12-18 -- 2.1.3-beta.40, lane STAT40, PR 3: the setup page and the Settings row

The approved "Title bar statuses v1" (owner, 16 December 2026) is three PRs. PR 1 made the
signals, PR 2 the fold (ADR-062), and this is PR 3: the one-time choice and the row that
changes it. It adds no ADR; the fold's ADR-062 already says what the pins are.

### What PR 3 does

- **A setup page, Title bar statuses** (`onboarding/StatusesStep.tsx`, the row in `steps.ts`
  after `commandBar`, the page row in `OnboardingHarness.tsx`). `sinceVersion` is
  `2.1.3-beta.40`, `requiresSetup` is false, and it is NOT `freshInstallOnly`: an update
  shows it after the notes, a new install shows it in the run. Built on the command bar
  page's template: the title, a strip that plays (all inside, one part slides out, it goes
  back; one still frame under reduced motion, no timer), and two choices, **Hidden** and
  **Always shown**. No paragraph.
- **It opens on what the user has** (`lib/titleStatus.ts` `choiceOfPins`, read over the
  groups the bar has, see the review round below): every group pinned reads Always shown,
  none pinned reads Hidden, and a mix the user made in the fly-out reads neither (nothing is
  pressed, and Continue writes nothing). PR 2 migrated an
  update to `{'*': true}`, so an update opens on Always shown, and a new install on Hidden.
- **Continue writes one default** (`settingsStore.ts` `writePinsChoice`, `titleStatus.ts`
  `pinsOfChoice`): `{'*': choice === 'shown'}`, which clears every per-group pin. The page
  and the Settings row share the pair, so they cannot drift.
- **A Settings row, Title bar statuses** (`SettingsPage.tsx` `TitleBarStatusesField`),
  General, Defaults, right under Theme, the same two choices through the same writer. With a
  mix neither is pressed; pressing one writes it for every group again. A pin pressed in the
  fly-out updates the row (it reads the same setting). No new Settings structure.
- **Surfaces**: the 2.1.3-beta.40 changelog entry (and `CHANGELOG.md`, regenerated), Ask
  Conductor's Services, Shortcuts and Troubleshooting sections (the one-time pages after an
  update now include this one), the `tip.title-bar-statuses` tip, the Settings card of the
  guided tour, and the user guide (a Statuses button section). The PR 2 copy test is
  extended to pin them, and no longer says "no setup step or Settings row yet".
- **The built-app check** (`tests/e2e/title-bar-statuses.spec.ts`, a step of the dispatched
  Snap e2e job) gains two tests: the setup page from an update seed (preselected Always
  shown, the saved pins, shots of the strip in and out at 1600, light, and 1280), and Hidden
  then Continue, the Settings row and a mix.

### Behaviour changes, each with its own red commit

Four findings of the second merge check (carried into this PR), each red then green:

1. **A reconnect that ssh itself stops reads `gaveup`, not `back`** (`ssh-exec.ts`
   `openScriptStream` rejects with `sshStop`, `session.ts` `connectOnce`; red
   `c7c61732c`, green `4e2e2a065`).
2. **A terminal taken right after its attach reply closes the retry an earlier terminal
   opened** (`helper-pty.ts` `endOpenRetry(false)` before the give-up; red `d209f625d`,
   green `846375bd0`). Both cases (taken, and adopted) were run red against the unfixed
   source.
3. **A status line that changes nothing the title bar shows renders nothing**
   (`lib/sessionsOn.ts`, `useMachineParts.ts`, `useHelperCards.ts`; red `22cc89450`, green
   `54df1810a`): a burst of twenty status-line pushes counted twenty commits, a rename
   counted two where one was expected. The first burst and the ssh-config burst were seen at
   twenty in the red run; the fly-out-open count was not seen red.
4. **The Snap job's time bound counts the statuses, Agent tools and strip specs** (`ci.yml`
   `timeout-minutes` 248, 233 and 201; red `f2d0a39a2`, green `baa160c6a`), then again for
   the two tests this PR adds to the statuses spec (red `16af02f61`, green `48e81d6c5`: 254,
   239 and 207: the specs' own bounds, and the describe-level one for the tests without).

And the PR's own: the step (red `fd72c5e80`, green `e03674494`) and the row (red
`3225810f7`, green `6d36f54ed`). An update's notes run now ends on this page, so the notes'
button reads `Set it up` and its hint reads "Next: the settings this release added, and
nothing else." (or "..., then one question about Codex." while that question is still to come,
see the review round); four harness tests and three built-app specs that ended a notes run on the
notes page now end it on this page's Continue (`e03674494`).

### Mutants, each killed by a named test

- the step marked `freshInstallOnly`: the registry test (not fresh-install only, and not a
  page that makes anyone due), the gate test (the real registry for an update), and the
  step's "is new to an upgrader" test (4 cases);
- the wrong `sinceVersion` (beta.39 and beta.41): the registry's frozen table, the gate
  test, and the step's flow test (3 cases each);
- Hidden preselected for an update: the step's "is Always shown for an upgrader's migrated
  pins" and the mix, per-group and Continue cases (4);
- a per-group pin left after Continue: the step's "writes the one default and clears the pin
  of every group" and the row's "the default alone" and "still writes from a mix" (4);
- a mix that presses a choice: the step's mix cases (2) and the row's six, among them "is
  neither for a user's own mix" and the two fly-out cases;
- the strip ignoring reduced motion: "is one still frame under reduced motion, and holds no
  timer"; the row moved after Check for updates: "is right under Theme".

### What this PR leaves for later, and the defaults it took

- **Left for later PRs**: nothing of the three-PR plan; the lane is done with this PR once it
  merges. The README needs nothing (its Statuses line from PR 2 stands; the page has no
  README shot).
- **Every update is asked once.** PR 2 already migrated an update to `{'*': true}`, so the
  page asks again only to let the user change it; skipping (Continue on what is pressed) is
  safe.
- **No canvas round for the page**: it is built on the command bar page's template, which
  the owner approved, and the words are the mockup's. The page's shots are part of the
  built-app check.
- **A mix at the page leaves Continue writing nothing**, and the page does not press either
  choice for it (the Tab stop is on Hidden so the group stays reachable).
- **Continue does not wait for the save**; the write is the same fire-and-forget the other
  settings make.
- **The still frame under reduced motion is the "out" frame** (one part beside the button),
  because that is the frame that says what the button does.
- **The strip is decorative** (`aria-hidden`); the choices carry the page's meaning.
- **The Settings row sits under Theme** in Defaults, as the brief put it; Theme is the one
  row there that is also about how the bar looks.

### ADR-009

No path of the security list is touched (no IPC, preload, MCP server, PTY argv, credentials,
updater or `webPreferences`; the SSH blast radius is not edited). The three remote fixes
above are in `ssh-exec.ts`, `session.ts` and `helper-pty.ts` of the remote helper, which are
not on the list; no adversarial pass is expected, and the SSH live matrix is not triggered by
them (none of its listed files changed).

### Review round 1 (the independent Opus review of PR 3), each finding red first

Every finding was taken. Each behaviour change is a red commit, then its green one; the
two comment moves and the comment reword are single-file edits that skip an independent
review (a move of two declarations, and a sentence).

- **The choice is read over the groups the bar has, not every key the pins hold** (MAJOR;
  red `056534772`, green `688b27f25`). `choiceOfPins(pins, groupIds)` reads each group by the
  bar's own rule (`isPinned`: its pin, else the default, else hidden), and
  `statusGroupIdsOn(settings)` names the groups (the app's own, then each assistant in use,
  `harnessesInUse` in `onboarding/provider-choice.ts`). Before, the default counted as a group:
  un-pinning every group in the fly-out over `{'*': true}`, or pinning every one over
  `{'*': false}`, left the page and the row on neither choice while the bar looked plainly
  Hidden or Always shown. This also settles the NIT on a pin kept for an assistant since
  switched off: that pin is not a group on the bar, so it is ignored (kept in the file,
  "kept and ignored" as the brief says). The reading with no group at all is the default alone.
  A new test (`titlebar-provider-status.test.tsx`) holds `statusGroupIdsOn` to the groups the
  pinned bar draws for each of five on/off pairs of the assistants. Not done: no change to
  what the fly-out writes (a press still writes its own pin; the reading is what changed).
- **The notes' hint no longer says "and nothing else" while the Codex question is still to
  come** (MINOR, reported twice; red `5e7162e66`, green `1724101f3`):
  `notesRunSettingsHint` says "Next: the settings this release added, then one question about
  Codex." while it is (the rule the end hint already follows), and the O3 cases that had moved
  off that case are back (from 2.1.0 and from beta.39 with the question open). The Codex
  reconfirm spec reads the hint in the built app (`301d60a13`).
- **The Settings row's two choices are two filled buttons** (MINOR; red `eaa64b838`, green
  `6e5791162`): drawn as Settings draws Cursor Style (the pressed one `bg-blue/20 text-blue`),
  each taking the room its words need, not the header's bordered track across the column, and
  with the strong focus ring Settings gives every control (the first take had the translucent
  one; `settings-select-focus.test.ts` caught it in the broad run, red `76f542060`, green
  `9bf3e167e`). The
  header's `Segmented` is left in `rows/RowParts.tsx` (no other file uses it now; it is not
  mine to remove). The built-app spec takes a light shot of the row too
  (`statuses-settings-row-light-1600.png`).
- **The page tells assistive technology what each choice does** (MINOR; red `3520bcc11`, green
  `78938d9a1`): the choices are labelled by the title (`aria-labelledby`) and each has an
  `aria-description` ("Folded into the Statuses button. News slides out." and "Every group
  stays on the bar."), with no visible word added.
- **The page's button reads Continue when it ends the run**, as the notes page's does (NIT; same
  commits): the harness passes `isLast`.
- **The arrow keys step from the card that has focus** (NIT; same commits): with a mix the
  first key took Hidden whichever arrow it was; it now takes the other card.
- **Held by the built app too** (`824f1dc89` red, `09e1e7e99` green): the statuses spec presses
  every pin in the fly-out both ways (un-pin all over Always shown reads Hidden; pin all over
  Hidden reads Always shown). Not run here (the Snap job runs it); the bounds are unchanged
  (the steps are inside the existing test).
- **Two JSDoc blocks re-attached** (NIT; `36b3cad4d`) and **the `openScriptStream` note says ssh
  stopped before the session helper was reached** (NIT; `8e5f6c85a`): the sign-in refused and
  the host key cases did get an answer from the machine's sshd; it is the session helper that
  was never reached. The classification (gaveup) is unchanged.
- **The taken-after-attach-reply test delivers the take-over as the connection does**
  (NIT; `b62e5444a`): the holder's own notice (code `replaced`) through the connection, so the
  terminal's notice handler marks it taken. Shown red with the fix removed (both the launch and
  the adopt case fail), green with it.
- **The user guide says the row reads the groups in the list** (`9432a1be6` red, `4bb6339af`
  green).
- **The WP1 ledger files this PR edits**, for the orchestrator to settle (linecount or predicate
  drift; no new file matches a predicate, and the ledger and manifest are untouched): the list
  is in the report of this round.
- **Declined, with the reason: the strip does not follow the choice** (NIT). PROPOSAL section 4
  and the brief say the strip plays (all inside, one part slides out, it goes back), the same
  whichever choice is pressed; drawing it still for Always shown is a change to the approved
  page, which has no canvas round of its own. Left as built, and named here so the owner can say
  if the page should change.

New mutants of this round, each killed by a named test: `statusGroupIdsOn` leaving out the
assistants (12 cases); the default counted as a group again (8); the button always saying
Continue → (the page test) and the harness not passing `isLast` (its test); the arrow keys
stepping from the chosen card (the focus-ahead test); the hint always saying "and nothing else"
(2); `aria-description` removed; the pressed button not filled.

### CI

The first run of this PR's tip was run 50205422668 on `e617ef196` (dispatch of `ci.yml` with
`windows_tests=true` and `snap_e2e=true`): success, 18 jobs, the Snap e2e job about 21 minutes.
This round's final tip is dispatched once with the same two inputs and `remote_helper_e2e=true`
too, since the three remote and helper fixes of the merge check change the bridge open and the
reconnect on the main side; that run is named in the report of this round (a fragment cannot
name the run of its own head). Not run here: the Opus reviews and the Fable look at the shots,
which are the orchestrator's.

### The merge into beta.40: the recheck's three NITs

Taken in the merge round on the integration branch (the recheck passed with these three).

- **The row writes the choice it shows when the pins are not that choice alone** (`92abb82e4` red,
  `5ad064aa0` green; the cases were reworded in `dc17e1659` so the file names no second
  assistant and the WP1 gate does not match it). The row reads the choice over the groups that
  are on, so `{'*': false, aicc: true, claude: true}` with the second assistant off reads Always
  shown while the saved default is Hidden. A press of that choice used to write nothing, so a
  group added later (the second assistant switched on) arrived folded under a row that read Always
  shown. `pinsAreChoice` (`lib/titleStatus.ts`) says when the pins already are the default alone;
  only then does a press write nothing. A press that writes uses the same `writePinsChoice` as the
  page's Continue.
- **The row selects its groups through `statusGroupIdsOn` alone** (same commits): it selects
  `statusGroupIdsOn(s.settings).join(',')`, a string the store compares by value, so
  `SettingsPage` names no assistant's setting; a source check holds that, and
  `titlebar-provider-status.test.tsx` still holds `statusGroupIdsOn` to the groups the bar draws.
  `TitleBar` keeps its own `on` flags, as before.
- **The Snap job test reads the statuses spec's code for un-pin all and pin all** (`d7127d9e3`
  red, `16f73d46d` green): it dropped the comments of the spec and looks for the two
  `expect.poll` lines that wait for the saved pins of each case. A copy of the spec with the code
  of either step taken out, its comments left, reads as not driving it (red against the phrase
  check it replaces).
