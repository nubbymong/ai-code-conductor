## 2026-12-08 -- beta.32 lane L1: no endless motion, and the window's two motion states (#555)

Plan v3.3, section 3.1 (D12 to D15, D58). Base c13fb10ef, the beta.32 integration branch with
L0 merged. With eight busy tabs on beta.30 the window drew a frame on nearly every screen
refresh (GPU process 61 to 73 % of a core, renderer 50 to 56 %); every sidebar and status
loop ran for ever. This lane makes the shell's motion still or finite, and stills the rest
while the window is hidden or has no focus.

### What changed

- Working is a still state (D12): the play chip holds at full strength and only eases in and
  out with its FadeSlot; the context bar's sweep is gone (`styles.css`, `sidebar/Badges.tsx`,
  `sidebar/SessionRow.tsx`).
- Needs-you pulses three times from its rest tint and ends on it (D13,
  `utils/injectAttentionStyles.ts`); the nav dot pulses three times.
- The update pill and "a page is waiting" pulse three times; the browser button's loading dot
  three times when loading starts; the pending meter sweeps six times, about 10 s, and rests
  on the faint glow reduced motion shows. The Live dot and the page-ready dot hold still
  (D14; `WebviewButton.tsx`, `LogsPane.tsx`).
- `src/renderer/lib/windowMotion.ts` (new) puts `data-window-motion` on `<html>` from the
  window's own events, no IPC: `hidden` while the page is hidden or minimised, `unfocused`
  while shown without focus. App.tsx starts it with one import line. `styles.css` pauses every
  animation under `hidden`, and sets `animation: none` under `unfocused` on the allow-listed
  loops and the three signals that ask for the user, which pulse again when focus returns
  (D15, D58). Progress signals and one-shots are not touched.
- The usage index spinner's inline animation became the class `.indexing-spin`
  (`tokenomics/IndexingState.tsx`), so the window rules reach it.
- Two unit tests: `motion-census.test.ts` (every loop and repeated signal is in a list, no
  animation set from code, the renderer's signals) and `window-motion.test.ts` (the two rules,
  the page's mark). Both red on the base, 18 tests, and green here. The two tests that pinned
  the old loops now pin the still chip and the three pulses.
- `tests/e2e/window-motion.spec.ts` (new): eight restored tabs on a CLI stand-in, part 1
  focused and part 2 shown without focus, each placing the window on the primary display and
  setting its own state first. Its mutants run in the same run (the chip's loop put back; v1's
  single pause).

### Decisions taken inside the lane

- The census lists live beside the rule in `windowMotion.ts`, so the two tests and the e2e
  read one source.
- The `hidden` rule uses `:not(#window-motion-none)` (an id no element has) to outrank any
  class rule whose `animation` shorthand would set the state back to running. No
  `!important`.
- A window that loses focus while a frame of the page (the canvas, the browser pane) holds
  it sends the page no event; the state is read every second only while a frame holds focus.
- Reduced-motion rules were missing for the nav dot and Tailwind's ping on the browser
  button; the new classes have them.

### Review round (one Opus review, one fix round)

- Focus that comes back into a frame (the canvas, the browser pane) after the window lost focus
  sends the page no event, and the once-a-second read stopped as soon as it found no focus, so
  the mark stayed `unfocused` while the user worked in the window. The read now runs while a
  frame holds focus and the page is shown, focused or not; a read that finds no change writes
  nothing. Red without the fix: `window-motion.test.ts`, the frame focus-return test.
- The e2e counted xterm's own cursor blink (its DOM renderer, where WebGL is not, blinks the
  focused terminal's cursor with `1s step-end infinite`) as one of the app's loops. It now
  records that blink apart, at most one, and asserts on the app's loops alone.
  `windowMotion.ts` names it as the library's, outside the census.
- Playwright turns the page's focus emulation on from its own session, and a session that
  sends the state it last sent changes nothing; the e2e turned it "off" from a fresh session,
  which would have left the page focused and part 2 unable to reach `unfocused`. It now
  sends on, then off.
- The pending meter's last sweep handed over to its faint glow in one frame. A second
  animation, 300ms from no glow onto the overlay's own opacity, delayed by the sweeps' 9.6s and
  with no fill, makes that gentle. Count (6), reduced motion and the no-fill rule unchanged.
- The census failed no variant (`motion-safe:animate-spin`), important mark, bounce, arbitrary
  or custom animate utility in a listed file, though the `unfocused` rule matches none of
  them. Each is now a finding; `animate-none` is not.
- The pause check read `styles.css` and `onboarding.css` only. It now reads every stylesheet
  under `src/renderer` and the one `injectAttentionStyles` writes.
- `tokenomics/IndexingState.tsx` (this lane's file alone) lost its explanatory sentence under
  "Indexing usage data" (#565, the owner's rule that pre-existing issues are fixed).
- Three test files outside the plan's Edited list changed, each because it pinned what this
  lane changes: `active-indicator.test.tsx` and `inject-attention-styles.test.ts` (the old
  loops) and `tokenomics-new-components.test.tsx` (the sentence). L13 merges after L1 and
  rebases onto L1's `active-indicator.test.tsx`.

### Left to other lanes

- The snap-e2e step that runs the new spec was the integration lane's to add (`ci.yml`, D8).
  The integration owner handed it back to this lane with the review's open MAJOR (the e2e had
  never run, so F2 and F3 were unmeasured); see the follow-up below.
- Security: no IPC channel, preload, main-process, PTY, credential or `webPreferences` change.
  ADR-009 does not apply; nothing for #320. The follow-up adds two steps to a dispatched job that
  only reads (no secret, read-only permissions), gives two of that job's Playwright runs an
  output folder of their own, raises the job's timeout for the two later checks' bounds and
  changes two unit tests; nothing for #320.

### Follow-up: the motion step, F2 and F3

- `ci.yml`'s snap-e2e job runs `tests/e2e/window-motion.spec.ts` after the Accounts layout
  check, whatever the checks before it answered: retries off, one worker, and the no-retry check
  on its own JSON report. Its readings go to `window-motion/` in the uploaded folder.
  `snap-e2e-job.test.ts` holds both steps: red without them (3 of 24 failed) and against four
  mutants of them (no `--retries=0`, no `MOTION_E2E_OUT`, no `!cancelled()`, the check reading
  another report), green with them.
- First run: dispatch 48067465336 at 0f21a673b (`windows_tests`, `snap_e2e`), attempt 1, every
  job green. The spec passed both parts on its first run, so no spec or app file changed.
- F2, frames: countable through the browser's tracing. With eight working tabs and nothing
  changing the window drew 31 frames in 5 s (budget 60); with the working chip's loop put back,
  320.
- F2, the window's state on the runner: placed on the primary display (0,0, 1280 by 720) the
  page reads shown and focused, with the focus emulation off. The window's own `focus()` gives
  focus and its own `blur()` takes it (`unfocused`, still shown); the emulation alone does not
  blur the page. No second window was needed.
- F3: focused, eight working tabs, no mark: no endless animation of the app (and no cursor
  blink); with the chip's loop put back, 8. Shown without focus: none.
- Part 2: v1's single pause holds an entry at opacity 0 (control 1). Without focus an entering
  chip reads opacity 1, and a starting tint 0.1, its rest tint, with no animation running. On
  focus the tint pulses again and a pending meter whose sweeps had ended does not sweep.
- The census test renders the working chip through React again (`createElement` with a typed
  cast, so the file's strict typecheck passes); it is still red when the chip carries
  `working-pill`.
- F1 (CPU on the owner's PC) is not CI's to measure; it stays with the main session.

### Review round of the follow-up (one Opus review, one fix round)

- No step of the job may continue on error. The three run tests guarded `continue-on-error` with
  a regex on the shell command, but the key belongs to the step, so they could not fire (the
  Snap and Accounts pairs had it before). The `Step` type has the key, one test reads it on every
  step, and the dead alternatives left the regexes. Red with `continue-on-error: true` on the
  motion check, the motion run, the Accounts run or the Snap no-retry check (1 failed each).
- Each `playwright test` run clears its output folder when it starts (Playwright 1.63,
  `runner/index.js`, the "clear output" task; only the UI mode keeps it), and the config names
  none, so each of the job's three runs cleared `test-results`, which is uploaded at the end:
  on a red Snap or Accounts run its failure files never reached the artifact. The Snap run keeps
  `test-results`; the Accounts and motion runs pass `--output` with a folder from their own env
  (`accounts-page-results`, `window-motion-results`, inside the uploaded folder). A test reads
  the three output folders and requires them to differ. Red against the old `ci.yml` and against
  six mutants (the flag off either run, a folder outside the uploaded one, two runs on one
  folder, the motion run on its readings folder, the variable unset).
- The dispatch input's text and the job's header now name the motion check and what its runs
  upload. The timeout moves by the sum: parts one and two alone are bound to about 38 minutes,
  the Accounts check adds 2 (a hook and three tests at the config's 30 s) and the motion check
  8.5 (its spec's 150, 180 and 180 s), so 45, 70 and 74.6 become 56, 81 and 86 (rounded up) for
  no paste part, `probe` and `gate`. The test reads the motion spec's three bounds and computes
  the figures from them. Raised for those two bounds, never to answer a red run; the whole job
  took about 5 minutes in both dispatches.
- Not changed, for the integration owner: the header's own sum for `probe` (45 + 2 + 2 x 14.5)
  comes to 76, not the 70 it states, and the ledger's evidence text for the paste gate still says
  75 (the figure of beta.22, true then).
