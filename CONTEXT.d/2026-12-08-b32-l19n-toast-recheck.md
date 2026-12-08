## 2026-12-08 -- beta.32 lane L19 recheck: start notes in the toast, the needs-you mark, the toast spec in CI (planning #553)

Premise: the independent recheck of lane L19 (2026-12-08-b32-l19-tab-toasts.md) found the
lane short of its brief. MAJOR: tests/e2e/tab-toast.spec.ts drew a probe from the toast's
classes, never the real component, and ci.yml did not run it. MINOR: TerminalView's start
notes were still a bar of sentences above the terminal (the in-flow pattern the owner
rejected), and the mockup's needs-you mark on a tab was not built. NITs: a native pane's band
ended as the lip began to fall, Dismiss gave the keyboard to the tab's own terminal with the
partner shell on show, a shadowed name in CommandBar say(), and two tests counted misses
without asserting their causes. The owner's #565 rule (a state and 1-3 words, no sentences)
applies to every toast.

### What changed

- Start notes are the tab's toast (TerminalView sayStartNote): the notes of a terminal the
  session helper lost and the app started again (restarted, resumed, pick conversation, started
  again), a Switch account whose conversation did not come along whole, saved CLI arguments a
  start left out, Plan mode not on, and the usual SSH path. lib/tab-toast-words.ts reads each as
  a state and 1-3 words ("Helper lost session" / "restarted, resumed", "Conversation not
  carried" / "new conversation", "CLI arguments left out" / "edit the config", "Plan mode not
  on" / "read-only, type /plan", "Usual SSH path" / "End to move"), the sentence kept on the
  toast's title. Tone info, 7 s, and the time starts only once the tab's toast draws it, so a
  note of a tab in the background is not gone before it is seen (pasteHintStore untilSeen and
  seen). Two notes of one start are two toasts, the second waiting behind the first (queue),
  so no hint passes three words. A terminal lost again clears its own start notes (origin
  start:<pty id>) before Disconnected is said. The bar is gone. The re-attaching and Restart
  notes are lane L15's and are not touched.
- The needs-you mark (TabBar TabNeedsYouMark, the mockup's marks()): a tab whose toast holds a
  notice of tone needs that waits for an answer wears an amber dot with a soft halo in the close
  button's place, which it gives back under the pointer; it beats as the toast's needs-you icon
  does. Not for a timed notice, Disconnected, or a notice of a run the tab has since restarted.
  A canvas decision keeps its own mark.
- A native pane keeps its band until the lip's fall ends (TOAST_MOTION_MS, none with motion
  off). Dismiss gives the keyboard to the pane on show, the partner shell's when it is.
  CommandBar say(): the inner name is `offer`. The tally tests assert each miss's cause.
- CI: the snap-e2e job runs the toast spec after the motion check ("Run the tab toast layout
  check", then "Fail a toast run Playwright retried or reported flaky"), its readings and three
  shots in snap-e2e/tab-toast of the job's artifact. The job's timeout is 63, 96 and 93 minutes
  (was 57, 89, 87) for the spec's slots: two hooks and five tests, bounds of its own 150 s, 60 s
  and 60 s, 6.5 minutes. tests/unit/scripts/snap-e2e-job.test.ts pins the steps, their order,
  the sum, the output folders and the dispatch input's text.
- The spec runs the real toast in the built app: two Claude Code tabs on a CLI stand-in, the
  first tab's "Nothing to paste" from a right-click with an empty clipboard, and the second
  tab's "Review 1 not delivered" from a seeded decision record that the app's start reads back
  as not delivered ("app restarted", or "session ended" once the tab's new run has started:
  spawnPty's kill ends the last run's session, forgetCanvasMarkers). The first dispatch (run
  48140387347, on the second commit) measured the old bar moving the strip 25.5 px and the info
  toast moving nothing, then failed on the decision's hint, which the spec held to "app
  restarted" while the real app said "session ended"; the spec now takes either, and records
  which. The terminal, the strip and the command row are measured
  before, during and after, after the old bar, put into the real command bar, is measured
  moving them. Disconnected is still drawn by a probe: the runner has no session helper to lose
  a terminal.

### Proof

Each mutant was applied, run, and its file restored by byte check (logs in the lane's scratch
folder): sayStartNote says nothing, 15 red; the bar put back, 6 red; the mark never drawn, 4
red; the mark for any tone, 1 red; the run stamp not read, 1 red; queue off, 4 red; untilSeen
off, 2 red; the notes of one start joined again, 1 red; seen twice restarting the time, 1 red;
the carry, plan mode and lost-terminal rules each broken, 2, 1 and 2 red; the toast run step
removed, 4 red; its no-retry check removed, 1 red; the old job timeouts, 1 red; its output
folder the motion run's, 1 red; the spec's start bound changed, 1 red; the band without the
fall, 1 red; Dismiss to the tab with the partner on show, 1 red; the question cause and a sent
answer counted a miss, 3 and 1 red. Typecheck, the WP1 gate and the guards are green.

### ADR-009 notes for #320

No file is on ADR-009's path list: no IPC channel, preload line, PTY argv, credential or
webPreferences change. The start notes are the sentences the bar showed, now text nodes of the
toast (the sentence on its title attribute). The needs-you mark reads the renderer's own store.
The two ci.yml steps run one Playwright spec in the existing dispatch-only job, with its
read-only permissions and no secret; the spec seeds its own isolated data folder.

### For lane L10 (changelog, tips, app-knowledge; not edited here)

- Changelog: "A new start's notes rise from the status line too, in a few words; a tab with a
  notice waiting for you wears an amber dot."
- app-knowledge.ts: the quotes of "a note above the terminal" for a start's notes (restarted,
  account carry, arguments left out, plan mode, usual SSH path) now read the tab's toast
  (src/shared/app-knowledge.ts:29, :397, :475).
- tips-library.ts: a Switch Account tip says "a note above the terminal says why"
  (src/renderer/tips-library.ts:1357); the carry note is the tab's toast now.
