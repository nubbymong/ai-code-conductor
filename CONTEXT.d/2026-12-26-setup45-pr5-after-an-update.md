## 2026-12-26 -- What a person sees after an update (2.1.3-beta.45, SET45 PR 5)

After an update there are three steps: What is new on one page; Finish setting up, only when something is left to do;
then the sessions come back under the Restoring cover. No window asks which sessions to resume, from any earlier
version, and nothing on the two pages holds a session back: sessions that no row is about start behind them.

- One rule says what a start shows (src/renderer/setup/update-due.ts), read from the order of versions, never from
  the text of one. What is new shows once for each version. An app closed on either page shows it once more.
- A person from a stable release reads one summary of the release line; a person from a beta of the line reads the
  entries since. Only the release being installed says its warnings. Everything that changed opens the full list. A page
  with no line for the person is not shown.
- Both pages are drawn as approved: page one has the picture of what the lines change beside the lines, and page two
  has this computer and each machine side by side, joined by a line, with the other rows under them.
- Finish setting up: a row for each machine that a session about to come back runs on and that is not set up (one
  press adds the helper and brings the sessions back), the assistants that still need something, the computer's name
  when it was never named, the Transcripts line, old terminal logs (asked once before they are deleted), and on a Mac
  a permission. Leaving the page counts the Transcripts line as told, so no window repeats it. A saved config that
  cannot be read is said first. Old logs and screen recording bring the page up only the first time; later they stand
  there when something else does.
- A row asks for a password, a passphrase or a key file only where the machine does, and a field that appears
  leaves the keyboard where it is while you type in another one. A passphrase that was not taken is said so, and a
  press asks for it again. Stop ends a set-up that checks a password or a key file, waits for an answer or puts the
  helper on the machine, and Set up goes on from there; in the window of one machine an open question has Cancel
  alone, which ends it. A set-up belongs to its machine, not to the page: Back keeps what it was doing, and it goes on
  behind the Restoring cover. A saved connection is set up at its own address.
- A sign-in check that cannot tell says so, with Try again, and asks for no sign-in. The first setup also offers a
  quiet Sign in under that row, so a check that keeps not telling never holds its page.
- A config whose machine is not set up opens one window at its first start (name, what is added, Set up and start)
  and the session then starts by itself. A tab of such a machine that is already open says so in its own pane, with
  the same button.
- A config that cannot start says what is wrong with it, by the check the door itself uses, and no window opens for
  its machine.
- A machine the helper has no build for is a notice, not an error, in the row, the window and Add a machine. Its
  one button opens a new issue carrying only the system and the processor, each read against a list of known words.
- A session an older version left under tmux is never ended by Set up; the helper attaches to it when its tab starts.
- Where two entries on the machines list are one computer (the same user and a host key in common, which Mac and Linux
  machines give), Remove of one signs no account out and takes no skill away there, and says so.
- The notice on refreshed session colours comes at the first start that shows no update pages.
- The old update pages, the release notes modal, the one-time questions and the page's own door for ending a left
  session are deleted with their tests; the ender keeps the one kill line the app uses.
- The built app is walked from the data of 2.1.2 and of earlier betas (tests/e2e/update-flow.spec.ts) in the Test
  and Windows build jobs, and pictures each case light and dark at three sizes; the remote helper jobs do the same
  for what needs a machine (tests/e2e/remote-app-machine.spec.ts). The Snap job's time limits are lower for it.

The drawing's "The update did not finish" case is not built, because the version that starts after a stopped update
offers it again by itself:

- Windows: the app starts Setup and exits (src/main/ipc/update-handlers.ts:589 and :598). A Setup that was
  cancelled or failed leaves the old program, whose next start checks for an update as its bottom bar mounts and
  every 30 minutes (src/renderer/components/BottomBar.tsx:299-320). The saved tabs carry that version's own mark,
  which is not newer than it, so they are offered as after any other start.
- macOS: the disk image is opened and the app exits (update-handlers.ts:578 and :598). An app not dragged in is the
  old one, and it offers the update again the same way.
- Linux: only an AppImage is built (package.json linux target; .github/workflows/release.yml:1633-1634). The new
  image is in place before the app exits (src/main/github-update.ts prepareLinuxAppImageUpdate), so a later start
  runs the new file; a failure to put it there or to launch it keeps the app open and says so.

ADR-009 note: one new IPC channel, machines:remote:add-stop, and two new fields on the connect request. The channel
answers the app's own window only, takes the token of an Add in progress, or the name a Connect was given (checked
against the same pattern as the Add itself), and can only end that step: it cuts the ssh runs it started and records
nothing. The fields are thisAddress, read as true and nothing else (a machine found at another address does not end
the set-up of this one), and stopToken, the name a Stop of that Connect uses. The pages' answer door takes "the pages were passed" alone and refuses
anything else. A password or passphrase typed on a row goes to ssh for that attempt and is not kept. A refused add
returns its kind of failure, and an unsupported machine's system and processor, which reach a public issue address
only as known words; the renderer opens that address with the existing open-external call. Sign-ins, the delete of
old logs and the helper's install run through the paths that were there. An adversarial pass is owed before this
merges to a release, as for any new channel.

### Lines for the beta.45 entry

What is new:
- After an update: what is new, on one page, then your sessions.
- An update no longer asks which sessions to resume: they open again by themselves.
- Remote sessions from an older version set up their machine in one press.

Size: the product code is 4,590 lines in and 3,730 out, the tests 5,870 in and 8,140 out, more than first estimated
(620 and 3,300; 900 and 5,000), because the estimate was made before the drawing: both pages as drawn, the set-up
window, the tab's own pane and the one store every set-up runs through came with it.

Changed in this lane already: app-knowledge (the pages after an update, a machine that is not set up, the Codex
question that is no longer asked), the Feature Guide tip and the remote-sessions tip, README and
docs/USER_GUIDE.md. Public issues 906 and 908 are mended here, so no known-issues entry is added.

Left for later: the changelog entry and the version number, which belong to the beta.45 branch; the app's new name.
