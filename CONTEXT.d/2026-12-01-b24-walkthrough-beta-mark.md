## 2026-12-01 -- The first-run walkthrough shows the Beta (or RC) mark from its first page

aicc_planning#472, for 2.1.3-beta.24. Found on the VM run of the published 2.1.3-beta.23
(fresh install, Windows): aicc_planning#469 put the title bar's Beta chip and the footer's
Beta pill on screen from the first walkthrough page, but the walkthrough covers the whole
window (`.ob-root`, `inset: 0; z-index: 100`), title bar and footer included. Its own top bar,
which stands in for the title bar (#211), showed only the logo and the app name, so a fresh
beta install showed no Beta mark a user could see until the walkthrough ended.

- **Cause confirmed** on `origin/beta` 0ce3c82e: `OnboardingShell.tsx` had no mark, and the
  marks in `TitleBar.tsx` and `BottomBar.tsx` sit underneath the covering page.
- **One chip.** The title bar's chip moved, unchanged, into its own component
  (`src/renderer/components/PrereleaseChip.tsx`): its label rule ("RC" on an rc build,
  otherwise "Beta") and its look. It shows while the settings store's `updateChannel` is
  `beta`, which the store sets through `effectiveUpdateChannel` when settings load (#469), so
  nothing of that rule is copied. The title bar and the walkthrough's top bar both render it;
  the title bar adds only its left margin, and the walkthrough bar spaces its items itself.
  It sits right after the app name. Every page drawn in that shell gets it: the walkthrough,
  the release notes run and the one-time pages shown in it after an upgrade, all of which
  cover the title bar too.
- **The folders page and Claude CLI Setup** (`SetupDialog`) are left as they are. Their only
  bar is the bare drag strip holding the window buttons (`WindowDragStrip`), with no app name
  for the chip to sit beside; the ticket says not to add a bar for this. On the folders page
  of a fresh install no settings are loaded yet either, so the store still holds its default.
- **Existing installs need no recovery step.** Nothing is saved; the mark is drawn from the
  channel in effect at every start.
- **Tests.** `tests/unit/renderer/onboarding-shell-beta-mark.test.tsx`, with the real settings
  store loaded through `hydrate`: a beta build with nothing saved shows Beta beside the app
  name; an rc build reads RC; a chosen "Stable only" shows none and picking beta releases
  shows it at once; picking "Stable only" takes it away at once; a stable build shows none
  and shows Beta when beta is saved; and the walkthrough's chip is the title bar's chip (same
  label, same classes apart from the title bar's margin, same style). All six are red with
  the shell's chip removed. The #469 test (`update-channel-follows-build.test.tsx`) still
  pins the title bar chip and footer pill.
- **Contrast pinned, and one fill fixed (review round 1).** On the walkthrough page the chip
  is a pill like the page's badges, which are all pinned, so `token-contrast.test.ts` now pins
  it too: it reads the chip's colour and fill from the component, and the title bar's status
  tints and their strengths from `TitleBar.tsx`, and it lists every file that draws the chip
  with what is behind it, so a new one fails until it is listed. Measuring it found an older
  gap in the title bar: while a service is degraded the bar tints its middle, where the chip
  sits, with amber, peach or red at up to 15%, and the chip's see-through 16% wash over that
  tint measured 3.6:1 (dark) and 3.8:1 (light). The wash is now mixed over an opaque
  `--surface-panel`, as the attention pill does (`ui/StatusPill`): 4.91:1 dark and 4.72:1
  light wherever it is drawn. On the plain title bar the chip looks exactly as before.
- **Still to do.** The VM check the ticket asks for (a fresh install of the beta carrying the
  fix, the walkthrough's first page screenshot showing the mark) is not run here.
