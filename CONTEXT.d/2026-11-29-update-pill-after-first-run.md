## 2026-11-29 -- The footer Update pill checks again when the update channel changes

aicc_planning#455, for 2.1.3-beta.22. Found by the beta.21 post-publish smoke (row U3): on a
beta build's first run the footer Update pill never showed the waiting beta.21. The footer
mounts under the first-run pages and checked once, while the saved channel was still the
stable default (app.log: two checks on `channel: stable`, both "Up to date"). Onboarding's
TransparencyStep then saved `beta`, but the footer's update effect had an empty dependency
list, so nothing checked again until the 30-minute timer or a focus at least 5 minutes later.
Settings "Check now" found beta.21 at once on `channel: beta`.

- **The fix** (`src/renderer/components/BottomBar.tsx`). The update effect now depends on the
  store's `updateChannel`: a change makes one new check and restarts the 30-minute timer from
  it. Saving settings without changing the channel makes no check, and Settings checks only on
  "Check now", so a channel switch is one check, not a storm.
- **It reads the new channel.** `updateSettings` sends the `config:save` IPC from inside the
  store update, before React re-renders and runs the effect, and main's `config:save` handler
  writes `settings.json` synchronously before it answers anything else, so the new
  `update:check` reads the saved channel (`github-update.ts` getUpdateChannel reads the file).
- **A late answer from the old channel is ignored.** The effect's cleanup marks its checks as
  stale, so a stable check still out when the channel changes cannot hide the beta offer (and
  no state is set after the footer unmounts).
- **No recovery needed.** The bug left nothing wrong on disk: onboarding saved the right
  channel, and the pill caught up at the next scheduled check or restart.
- **Test**: `tests/unit/renderer/bottombar-update-channel-change.test.ts` (real settings
  store, the same `updateSettings` call onboarding makes; the mocked main answers from the
  last saved channel). Red with the fix reverted (one check, not two); the late-answer case is
  red with only the stale guard removed.
