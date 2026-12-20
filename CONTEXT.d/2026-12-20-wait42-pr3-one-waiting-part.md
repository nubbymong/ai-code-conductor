## 2026-12-20 -- One waiting part for every wait (2.1.3-beta.42, #823, PR 3 of 8)

The owner asked that every wait look the same, move, and say what it is doing in the words the place already had. This
PR is the part, its places and the net under them. The Transcripts name is PR 2 (already in); the logging process that
does not answer, with its Restart and the list's build count, is PR 4; the cover with the chips and ticks, the hand-over
of the splash and the rest are PR 5 to PR 8 of the same lane. None of those is here.

**The part.** `src/renderer/components/ui/Waiting.tsx`, three forms on one line of light: `WaitCover` (the app's mark,
a 230 px line, the word, an optional step line and version pill), `WaitColumn` (the line across the top, the word under
it, a number or an action at the far end) and `WaitEdge` (the line alone on a row's lower edge; with `lineOnly` it draws
no word at all, for a button that changes to its own busy word; with `showWord={false}` it says the word to a reader alone, for
a button that keeps its label). Nothing is drawn for the first 300 ms, except a cover and the 29 mounts that say `appearAfterMs={0}`
(below); the word becomes "Still ..." after 5 s (8 s on the splash, 60 s where the user is the one waiting: a sign-in in a
browser, a code to type, `WAIT_LATE_USER_MS`) with the seconds beside it, `99+` past 99 s, one shared timer for every part on screen, one live region that announces the
word and never the seconds. Reduced motion stops the light only. The two loops (`.wt-light`, `.wt-d i`) are
`WAIT_LOOPS` in `src/renderer/lib/windowMotion.ts`: they are in neither the `unfocused` rule nor the census's endless
lists, they keep running while another window is in front, and the `hidden` rule pauses them. The feature map has a new
`waiting` layer with the part's one action.

**The places (commits in order).** The Logs page's nine grey bars (`Skeleton.tsx` and `.lg-skel` are gone). The six
still Loading words: the app's loading screen, the setup dialog's first look, the Git panel's local git, the memory
reading drawer, the saved screen of a canvas recall, the Usage sessions table. The pulses and spinners of twelve waits:
the closing and updating cover (still a `DialogOverlay`, now holding the part's cover), the Usage summary, the first
index of usage data (a real number, `3 of 10 files`), Insights (running, New run, report), SSH connect, the browser pane's
four (the account check, the account page loading, a page loading, waiting for the page), and the refresh button of the resume prompt. Then the comment's other waits: the window picker, a canvas opening
read-only and loading content, a note decrypting, GitHub config, the usage limits, a captured run, the GitHub device
sign-in, the setup dialog's two CLI checks, the add-account dialog's status line, log and two Stopping, "Signing in now"
in two places, the providers card's checking, Codex setup, Find Claude; and the buttons of a long job gain the line along
their lower edge from the press: Delete and Export first keep their label (the word is for a reader alone); Delete old
transcripts, Adopt, Check again and the GitHub step's three change their own word and draw the line only; Reclaim and the
setup row's Discarding now say it in their status line. A button that only says Saving or Sending keeps its word and draws no
line. The Settings update check had a "Checking..." status line that was never drawn (the button's own word showed and the
line was guarded off while it checked); that dead branch is removed and nothing changes on screen.

**Counts.** The net, run on the part's own commit before any place moved, named 73 findings in 32 files (49 words,
22 placeholders, 2 covers); the list is in the PR. It is green now with 62 excused findings in 56 entries (BUTTON 38,
HOVER 8, NOWAIT 6, STAYS 7, SIGNAL 3), each with a file, the exact text, a count and a reason (a BUTTON entry is held to a
text drawn in a button, by the element it is in; the autosave status of the sketch pane and the Export all menu reason were
listed as buttons and are not). Mounts of the part: 58 in 36 files, each with its own test id. Tailwind animate- classes in use: 11 to 1 (the field that records a shortcut in Settings, which waits for a
key and not for the app; its `TAILWIND_USES` entry is the only one left). `DialogOverlay` mounts: 39, as at the base;
files with `inset-0`: 22 .tsx files, as at the base (a 23rd, `canvas-coords.ts`, is not a .tsx file and the net does not read it); the
net reads each .tsx one by what it holds.

**What differs from the plan.** (1) The resume prompt's refresh had a spinner (a real wait), not a pulse that "stands
still": it draws the edge, with no word, because the button keeps its own. (2) Words that moved into the part lost their
trailing dots (the moving line says it is working); the tests that pinned the dotted words follow. (3) The closing and
updating cover keeps "Closing" and "Updating" with the two fixed sub-lines it had ("Please wait", "Installing update and
restarting"); PR 5 takes those two sentences out. (4) Where the plan said the part's word is the place's own, a few words
are a state (a step of the SSH flow, the message of an Insights run): they are the part's `word` and change as the state
changes. (5) The eight that stay (one value's pending sweep, a checking dot) are named in the net's list, each by its mark.
(6) The Insights report that is read is a column in the middle of the page, not a skeleton of its cards. (7) The census's
browser-pane red cases run on the real `SettingsPage.tsx`, not on a fixture, and its rule that no selector of the part is written
outside the part's block of `styles.css` is read over every renderer stylesheet (the four that sit beside a page or an overlay count
whole, as they have no block of the part). (8) `.lg-rskel` stays as a margin class (`margin: 16px 20px`) on the Logs page's and pane's column, where it draws nothing else; a place pads its own wrapper (`.lg-edge--wait`), never the part. (9) The plan's
"nothing for 300 ms, except a press" is wider in the code: 29 mounts are drawn at once, and the registry says which kind each is:
20 are the answer to a press the user just made, 6 are a status word standing where a state word stands (a pill, a row's
line, the strip of the browser pane), 3 are a step that opens on its check (Find Claude, Codex setup, the Setup CLI check).
The quiet 300 ms stays for every load, and a cover is drawn at once on top of the 29. The changelog says so.

**What the net cannot see, and what holds it.** `tests/unit/architecture/waiting-part.test.ts` reads source: a word that
comes from another file or the main process, or a branch that never runs, is not found; an -ing word with no ellipsis that is
not in its word list is not a finding either (that is how "Discarding now" got by until the word was added); and a word that
comes from a .ts file is not read. `tests/unit/renderer/waiting-places.test.tsx` names 58 places, one per mount, each found
by its own test id (a mount with no id, an id used twice, a mount nobody registered or one that is gone fails), with its
form, its word, why it is drawn at once if it is, whether it is a wait the user is doing (a late point of 60 s) and whether
it is a button's own line. Each place names the test file that draws it in its waiting state, and one test of that file must name its
id and say its word: 57 are drawn by a test (the two render files beside the registry, `waiting-places-a.test.tsx` and
`-c.test.tsx`, and the existing tests of the Logs page, the accounts dialogs, the browser pane, the canvas pane, the Setup
dialog, Settings and the rest). One place is held without a drawing: the cover of the whole app closing, which only `App`
draws and `App` is too large to draw in a unit test; the registry holds its mount, id, form and words. The window-motion spec gained a part 3 (another window in front: the
loops run; hidden: none does; each reading red in the same run; processor time with a cover up and with none is recorded).
It runs only in the dispatched Snap e2e job on Windows, so it has not been run on a development machine. On that runner
neither minimize() nor hide() made the harness window's page read hidden (it sits off every display), so the part
puts the hidden mark on the page by hand when that happens and says so in its reading: it holds the stylesheet's rule
under the mark, and the step from the page's visibility to the mark stays with window-motion.test.ts. The first run of
the spec on the Windows runner read, over 5 s with the cover up and not, the renderer at 0.124 s and 0.078 s of
processor time, the GPU process at 0.537 s and 0.598 s, the main process at 0.053 s and 0.052 s (eight working tabs, the
window shown without focus).

**Ten mutants, all red:** the part taken out of one place; a second still "Loading..." in `GlobalLogsView`; the closing
cover put back as plain text; a new component returning "Loading..."; a new full-window `DialogOverlay` with only text; a
Tailwind pulse put back; an aria-hidden skeleton-like bar; one of the part's selectors added to the unfocused rule;
the hidden rule removed; an exception with no match. After the review, six more against the registry, each red: a mount taken
out, a user late point dropped, a kept word turned line-only, an at-once dropped from a step, an id used twice, a mount with
no id.

**User-facing surfaces.** Changelog and `CHANGELOG.md`: one line under 2.1.3-beta.42. App knowledge: the known issue about
the list being grey bars after the update now says a moving line with the words Building list, and its workaround says
to wait for the moving line (it still says the list is built once in the background); `docs/USER_GUIDE.md` carries the same known-issue sentence
(its only change). The session-cards paragraph's motion sentence, in app knowledge only, names the waiting line as the one
repeating motion that keeps moving while the window has no focus. Tips, the guided tour, the Feature Guide cards and the README: nothing to change (no page or control is new;
the browser button's pulse and a card's needs-you pulse stay as they were).

**ADR-009.** Touches none of the ADR-009 concerns (no IPC channel, preload, MCP server, PTY argument, credential code,
updater, `webPreferences` or runtime dependency). Renderer components, a stylesheet block, eight new test files (five tests and three helpers), edits to the tests whose words moved, and a spec. No
adversarial pass is run for this beta; the live SSH matrix is not owed (the SSH overlay is a component of the renderer,
not the statusline path).

**Still to come in this lane.** PR 4 (the process that does not answer, its Restart, and the build count the list's word then
carries) and PR 5 to PR 8 are not started here. The two fixed sentences on the closing cover and the SSH overlay's step
lines are the words a later PR of the lane may take out or move to one list.
