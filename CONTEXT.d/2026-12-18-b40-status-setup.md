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
- **It opens on what the user has** (`lib/titleStatus.ts` `choiceOfPins`): every group
  pinned reads Always shown, none pinned reads Hidden, and a mix the user made in the
  fly-out reads neither (nothing is pressed, and Continue writes nothing). PR 2 migrated an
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
nothing else."; four harness tests and three built-app specs that ended a notes run on the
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

### Not run here

The CI dispatch for the final tip, and the Opus reviews and the Fable look at the shots, are
the orchestrator's.
