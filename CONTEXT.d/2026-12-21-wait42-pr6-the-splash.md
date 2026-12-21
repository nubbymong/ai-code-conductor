## 2026-12-21 -- The splash (2.1.3-beta.42, #825, PR 6 of 8)

The splash is the approved "Restoring sessions" v3 drawing, 5.2 s from its first frame, on the spot where the app's window opens, with the app's window
shown UNDER it from the window's own ready-to-show (shown, but not made the active window: see The keyboard). Under the splash the window draws only its ground and its buttons, the app, or (PR 7) the Restoring
cover; nothing that waits for the user is drawn or takes a key until the splash is gone. PR 7 (the Restoring cover and its turn) and PR 8 (the Resume
window) are not started: `appReadyWord` takes a `restoring` input that App passes as false until PR 7's turn exists, so the word is never true and every
hand-over today is the plain fade.

**Time.** `src/main/splash-plan.ts` (pure): `SPLASH_MIN_MS` 5200, still form 1600, backstop 15 000 (kept), `SPLASH_POST_READY_MS` and the live `splashShownAt`
are gone. The hand-over is `max(first frame + 5200, first app:ready word)`; with the last word true it is also never before the restore is 0.3 s old (the
waiting part's own 300 ms, applied to the hand-over; it only matters for a restore begun after 4.9 s, after 1.3 s in the still form). With reduced motion
(`systemPreferences.getAnimationSettings().prefersReducedMotion`, read in main, passed as `?still=1`) the finished mark stands 1.6 s and the window is
swapped with no fade; no WebGL context is made. The no-WebGL form of the page keeps the 5.2 s (main does not know the page's WebGL state).

**Place.** The splash opens on the middle of the bounds the app's window will take, from the same `clampToVisibleDisplay(loadWindowState())` the window
uses (the work area of its screen for a maximised window), held whole on that screen; where holding it whole moves it off the middle, the hand-over is the
plain fade (so is Wayland). At `ready-to-show` the app window is maximised if it was, shown (with `showInactive()` while a splash is up, `show()` when none is), and the splash becomes its
child, stops being always on top, and follows its move, resize, maximise, unmaximise and restore.

**The keyboard.** A start that restores with nothing asked (a crash restart with kept tabs, an update with no notes due) runs under the splash, and the front
tab's terminal takes the focus the moment its window is the active one. So the app window is NOT made the active window while a splash is up; the keyboard
stays in the splash, where a blind Enter or Escape does nothing. `giveKeyboardToApp` (in the splash window's `closed` handler, so for every end: the
hand-over both ways, the still swap, the backstop, a page that did not load or died) makes it active, once, before `splash-gone` is said, and not for a window
that is gone or minimised. This is the plan's own rule (a blind Enter answers no question that cannot be seen) reached through the window's activation,
and held a second and a third way because `showInactive()` alone does not hold on every system: (a) Electron's `maximize()` of a window that is not shown SHOWS
it and, on Windows (`ShowWindow(SW_SHOWMAXIMIZED)`, then Activate) and Linux, activates it, so for a window saved maximised the `showInactive()` after it
changes nothing, and `showInactive()` is not supported on Wayland at all; `revealAppWindow` therefore gives the keyboard back to the splash window at once
when the app window holds it after the pair (`isFocused()`); (b) in the window no terminal takes the focus on its own while `useSplashUp()` is true: one guard
(`focusUnlessSplash`, in `splash-hold.ts`, reading the address, the latch and the 20 s backstop where nothing is drawn; the backstop is on one clock, the page's
load, for the guard and for every hook) stands at three sites in `TerminalView` (the terminal's attach, the ssh state, the window taking the keyboard) and at the
active tab's own focus in `useActiveTabEffect`. At the word `useActiveTabEffect` gives the front tab the keyboard it was kept from, a frame later and once,
unless a modal is up or the user is typing in an input by then (a tab being renamed, a text field clicked into under the splash: the terminal's own helper
textarea does not count). What follows the user's own act is not held: a click on the terminal, and a command chip's hand-off (`ccc:focus-terminal`: every
sender is a press or a menu choice and the command is already written into the session, so a keyboard left on the chip would send it again at the next Enter;
its modal check at focus time stays). The user can still click into the app window under the splash (its buttons stay live): that is a choice, not a blind key.
**Not proved here:** (1) macOS's own behaviour (its `maximize()` shows without the keyboard, per Electron's documentation, so nothing is taken back there);
(2) the hand-back on Linux: on Wayland (`showInactive()` is not supported) and on X11 (a window manager activates a window some time after it is mapped, so
`isFocused()` right after the pair is probably still false, the hand-back then does not fire, and the app window takes the keyboard a moment later) the
hand-back is NOT relied on, and the test fake's instant activation on Linux is the Windows case, not X11's. The renderer's guard is what holds on Wayland, on X11
and on macOS alike, and the changelog says only what that guard makes true (nothing the app asks of you takes a key), not that the window is shown without the
keyboard.

**Hand-over.** A true last word: main loads the same splash page with the fragment `#dock` (through the one `loadFile`; a hash change, no reload); the page
glides the mark 450 ms to the cover's place (the empty 40 x 40 place of the line's block), then main fades the window (the existing 310 ms). A false word, the
backstop, a page that did not load or died: the plain fade.

**The page.** `resources/splash/`: the approved drawing from the mockup (particles into AI, then </>, then the mark; crisp ring, letters and word over
them) as an ES module on the vendored three.js; the particle count is one constant (`PARTICLES`); 60 frames a second while gathering, 30 once formed. Under the
mark, the app's waiting part in plain CSS (a 2 px line, 230 px wide, light 1.6 s; Starting, then Still starting and the seconds after 8 s,
`WAIT_LATE_SPLASH_MS`), its numbers held equal to `styles.css` by `splash-page-line.test.ts`. Inter 600 (Latin subset, 16 KB) with its licence is vendored for
that word. `#logoSrc` and `splash-info.js` are as they were; `body.nojs` and the `nofx` form show the finished mark.

**Readings (off by default).** `CCC_SPLASH_READINGS=1`: main logs `app.getAppMetrics()` twice a second, the time to the splash's first frame and to the app
window's show (`src/main/splash-readings.ts`, a module of its own so `splash-assets-guard`'s read-only `app.*` rule on `splash-window.ts` still holds); the
page (`?readings=1`, `splash-readings.js`, not fetched without the flag) prints a frame-time histogram and, where the card has
`EXT_disjoint_timer_query_webgl2`, the GPU's own time for a frame, which main writes to its log. CI has no graphics card, so NO GPU reading exists for this
PR from CI or from this PC: the budget (2 ms GPU a frame; the app window shown no later than in beta.41 by more than 100 ms) is read by hand on an integrated
GPU before the release, with the particle count the only knob.

**What the window learns.** `splash=1` in the app window's load address only while a splash window exists (built page: query; development address: appended);
`splash-gone`, one more step on PR 5's `app:step` union, said when the splash's window is destroyed whatever ended it (hand-over, `did-fail-load`,
`render-process-gone`, the backstop, the code), and again at the end of every page load while no splash is up (a reload keeps its address and a splash can end
before the page is there). The preload keeps it as a latch (`electronAPI.splash.gone()/onGone`), apart from the steps of a close or an update, so a later cover
is never given it as its last word. In the window, `useSplashUp` is up from the first render while the address says so and the latch is not set, with the
20 s backstop of the page's load (the guard's clock). Held under it: the loading cover's waiting block, both set-up screens (the ground is drawn instead), the boot chain's drawn turn (`shownGate`),
the launch dialogs, the tip card, the new-account prompt and the Codex introduction. Not held: a restore with nothing asked (the turn that stands, so it
starts under the splash); only the prompt for saved sessions is the turn that is drawn. `appReadyWord` (beside `pickBootGate`) says null while loading, false
for every screen that needs the user (first-run and command-line set-up included, and a gate that is only a timer away) and for nothing to restore, true only
while a restore is under way; `AppReady` says it on change, once per value per page.

**ADR-009 note (no adversarial pass in this PR: the owner holds it for the RC round).** Boundaries touched, named so the pass can start from them:
(1) the new channel `app:ready` (window to main, `ipcMain.on`, `src/main/ipc/app-ready-handlers.ts`): one boolean, the app window's main frame only
(`appWindowSender`), anything else dropped, handler wrapped; it reaches `splashWord`, which can only choose how the splash ends and hold it longer (a script
in the app window can toggle true/false to keep the splash up until the 15 s backstop, no further); (2) the preload: `appReady(boolean)` and
`splash.gone/onGone`, a latch fed by the exact step `{ step: 'splash-gone' }` through the PR 5 parser; (3) the splash window's load address:
`index.html?build=<identity>[&still=1][&readings=1]` plus the fragment `#dock`, built only by main through the one `loadFile`; the page compares each flag with
"1", reads the build line with `textContent` only, has no preload, sandbox, strict CSP, no network, and its optional dynamic import is one fixed sibling file;
(4) the app window's address `?splash=1` (a UI hold only: a page that fakes it holds draws and terminal focus for at most 20 s) and the new `splash-gone` step on `app:step`;
(5) the app window's activation in main (`maximize()`, `showInactive()`, and `focus()` of the splash and then of the app window), which only moves the keyboard between
two windows of this app; the second and the third review round added no channel, no preload member and no address (the third touched only the window's focus calls
and one timer).
What an attacker should try: a page loaded in the app window that sends `app:ready` from a sub-frame, a second window or a webview; a way to make the splash
window navigate to anything but its bundled page (the query, the fragment, `will-navigate`, `window.open` from the splash page); a way to read the `build` or
`still` values as markup; a send of `splash-gone` from the renderer side; a forged `?splash=1` that holds a gate forever.

**What differs from the plan.** (1) Plan line numbers were stale; places were found by name. (2) PR 5 passes `--ccc-update`, not `--updated`; nothing here touches
that. (3) The 0.3 s rule is read as applying only while the LAST word is true (a restore that ended by itself under the wait is no wait). (4) The hold is released by the preload's latch
and by the window's own 20 s fallback, not by main alone, so a lost word cannot hold a screen for good. (5) Under the splash the app behind is not made inert (the
window's own buttons must stay usable: the user can close during the splash, as on the loading screen); the held pages simply are not drawn. (6) The line's
light is started on the clock (minus `Date.now() mod 1600` ms) in `splash-info.js`, the classic script that runs at parse time, not in the module
`splash.js`, which waits for its three.js import and would start the light first and move it later.

**Tests.** Red first (5 commits, then 3 more in the review round: the keyboard, the light's phase, the one pair of least-size constants, 2 in the second round:
a window saved maximised or shown where `showInactive()` is not supported, and the terminal's own focus under the splash, and 3 in the third round: an input
the user is typing in at the word, the command chip's hand-off, and a hook mounted late), then green. New: `splash-window-time`, `splash-window-place`, `splash-gone`, `app-ready-channel`, `splash-readings`,
`splash-page-line`, `splash-page-script`, `preload-app-ready`, `app-steps-splash`, `boot-gate-app-ready`, `splash-hold`, `splash-terminal-focus`, and the e2e spec `splash-forced.spec.ts`
(the one place the splash is forced on; two steps in the Snap e2e job, its timeout 216 / 248 / 263). Changed because their pins moved: `preload-app-steps`,
`shared/app-steps` (splash-gone is a step now), `app-lifecycle-wiring` (the resume gate split), `boot-overlay-wiring`, `hello-codex.acceptance` and
`onboarding-focus-trap` (the hold in App.tsx; moved in `809fb7643`), `splash-assets-guard` (asset list), `snap-e2e-job` (sum and steps), and `splash-window-time`
(its red cases were mended in the green commit `294277ee6`; and in the review round its two pins of the window's show read `showInactive` now). Also changed in the
review rounds: `splash-build-info` (the line's light on the clock: the light-phase cases), `splash-window-place` (the keyboard cases, and in the second round a window
saved maximised on Windows and Linux, macOS, Wayland, a splash that will not take the keyboard back, and a maximised window's five ends), `splash-hold` (the
guard's own cases and its source pins; in the third round the pin is 3 guarded sites in `TerminalView`, the chip's hand-off has a pin of its own, and the two
clock cases find the page's start on the fake clock by bisecting the guard, and in the fold, a case that pins the window's backstop past main's 15 s, and the bisected start anchored between two clock readings around the file's imports), `splash-terminal-focus` (the chip's hand-off now expects the focus, and the input
cases), and the fake window of `tests/helpers/fake-splash-electron.ts`, made honest in the second round (`maximize()` of a hidden
window shows it and, off macOS, activates it; one window holds the keyboard at a time; `world.showInactiveActivates` for Wayland).
Commit order on this branch, for whoever bisects it: `17cc8623e` changed App.tsx and moved only the `app-lifecycle-wiring` pin, so `boot-overlay-wiring`,
`hello-codex.acceptance` and `onboarding-focus-trap` stay red from there until `809fb7643`; the tip is green. The branch is pushed and is not rewritten; a later
lane moves a pin in the commit that breaks it.
Mutants (each red under its test): the second after ready put back; the centre of the primary screen; always-on-top left; the first word kept when a later one
differs; the backstop ending the splash without splash-gone; the prompt for saved sessions drawn under the splash; the waiting block drawn under it; app:ready
taken from any sender; no splash=1 in the address; splash-gone kept as a last step; the 0.3 s rule removed; a restore outranking a gate; the second round's: the
hand-back to the splash left out, the word's focus left out of `useActiveTabEffect`, the window-focus site left without the guard, the backstop dropped from
`splashStillUp`; the third round's: the input check left out of the word's focus, the chip's hand-off put back behind the guard, the hook's timer started at its mount; the fold's: the backstop lowered to 10 s, the guard's threshold halved. Probes of altered source
ran with `--fsModuleCache=false`.

**Hand-on to PR 7 (the Restoring cover).** (1) `appReadyWord` returns false whenever `pickBootGate` is not null; the restoring turn will be a boot gate
once PR 7 adds it, so the function must be reshaped to let that one turn say true. (2) The cover's light must start the way the page's does, at minus
`Date.now() mod 1600` ms (see `splash-info.js`), or the mark docks onto a light out of phase by up to 1.6 s; the `#dock` glide's target is the empty 40 x 40
mark place of the page's line block. (3) While the splash stands the app window is kept from the keyboard where a system allows it (see The keyboard): a cover or a window that takes the focus
"at the word" gets it when the window is made active, right after `splash-gone`. On X11 and Wayland the window can hold the keyboard under the splash all the
same, so the cover must not take the focus before the word: the renderer guard (`focusUnlessSplash`) is what holds there.
