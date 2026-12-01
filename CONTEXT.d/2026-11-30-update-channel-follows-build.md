## 2026-11-30 -- A beta or rc build checks the beta channel from its first update check

aicc_planning#469, for 2.1.3-beta.23. Found on the beta.22 fresh-install run: the first update
checks of a beta build ran on `channel: stable` (nothing newer offered) until the first-run
Review page saved `beta`, 4 min 28 s in. A beta installed over a finished stable install never
shows that page, so it stayed on stable for good. The verbose logging baseline and the Beta
chip and pill read the same saved value, so they were missing for the same time.

- **Cause.** The rule "a prerelease build belongs on the beta channel" (`channelForVersion`)
  was applied only as a one-time write by the Review page (`TransparencyStep`). Main's
  `getUpdateChannel()` and the settings default read a fixed `stable`.
- **One rule** (`effectiveUpdateChannel`, `src/shared/build-identity.ts`, beside
  `channelForVersion`): the saved value when `updateChannelChosen` is true (either way);
  otherwise `beta` when `beta` is saved (choices made before the flag existed carry no flag)
  or the running build is a beta or rc; otherwise `stable`.
- **Main.** `getUpdateChannel()` (`src/main/github-update.ts`) applies the rule to the settings
  file and the running version, and is now exported; the verbose logging baseline at start
  (`src/main/index.ts`) asks it instead of reading the saved value.
- **Renderer.** The settings store applies the same rule when settings load (`hydrate`), so the
  title bar chip, the footer pill, Settings and the Review page show what main uses. It never
  sets `updateChannelChosen`. After settings load, the Review page's write on mount does
  nothing: the store already holds the build's channel, so its check returns. It is kept only
  for a store that was not loaded through `hydrate` (the recap tests set the store directly),
  and it still never sets the flag. aicc_planning#455's re-check on a channel change is
  unchanged.
- **Existing installs need no recovery step.** The bad state on disk (`stable` saved with no
  flag on a beta build) is read through the rule at every start, so it is corrected without a
  write. The value the store shows is saved, without the flag, with the next settings save of
  any kind.
- **Seeds.** The training screenshot and tips scripts seeded `updateChannel: 'stable'` with no
  flag, which now reads as beta on a beta build (Beta chip and pill in the shots, beta-channel
  checks, verbose logging). Both now mark it chosen. The README shot seed and the e2e specs
  that seed a channel already did.
- **No downgrade.** `isOfferableTag` still needs a tag strictly newer than the running build;
  a test pins that `v2.1.2`, earlier betas and the running beta itself are never offered to
  `2.1.3-beta.22`, on either channel. Download verification is untouched.
- **Docs.** `docs/versioning.md`, Channels, client side, states which channel a build starts on.
- **Tests.** `tests/unit/shared/build-identity.test.ts` (the rule as a table),
  `tests/unit/github-update.test.ts` (the update check and its log line by build and saved
  settings, and the downgrade pin), `tests/unit/renderer/update-channel-follows-build.test.tsx`
  (real settings store loaded through `hydrate`: the chip and pill), and
  `tests/unit/main/verbose-baseline-channel-wiring.test.ts` (the baseline asks
  `getUpdateChannel`). Red with the source fix reverted; the chosen-stable cases are red with
  only the flag check removed, and the downgrade pin is red with `>= 0` or no version check.
  aicc_planning#455's test (`tests/unit/renderer/bottombar-update-channel-change.test.ts`)
  told the old story (a stable default, then onboarding saves beta), which no longer happens.
  It now starts from a chosen stable and has the user pick beta, the write the Review page and
  Settings make, and its mocked main reads the saved settings through `effectiveUpdateChannel`.
  Its cases are red with `channel` dropped from the footer effect's dependency list.
- **Still to do.** The two VM checks the ticket asks for (a fresh beta install, and a beta over
  a finished stable install) are not run here.
