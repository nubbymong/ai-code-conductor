## 2026-12-26 -- What a person sees after an update (2.1.3-beta.45, SET45 PR 5)

After an update there are three steps: What is new on one page; Finish setting up, only when something is left to do;
then the sessions come back under the Restoring cover, as before. Nothing on the two pages holds a session back:
sessions that no row is about start behind them. They replace the old update pages, the release notes modal and the
one-time questions, which are deleted with their tests.

- One rule says what a start shows (src/renderer/setup/update-due.ts), read from the order of versions, never from
  the text of one. What is new shows once for each version. An app closed on either page shows it once more.
- A person from a stable release reads one summary of the release line; a person from a beta of the line reads the
  entries since. Only the release being installed says its warnings. Everything that changed opens the full list.
- Finish setting up: a row for each machine that a session about to come back runs on and that is not set up (one
  press adds the helper and brings the sessions back), the assistants that still need something, the computer's name,
  the Transcripts line, old terminal logs, and on a Mac a permission. Leaving the page counts the Transcripts line as
  told, so no window repeats it.
- A config whose machine is not set up opens one window at its first start (name, what is added, Set up and start)
  and the session then starts by itself.
- A machine the helper has no build for is a notice, not an error, in the row, the window and Add a machine. Its
  one button opens a new issue carrying only the system and the processor, each read against a list of known words.
- A session an older version left under tmux is never ended by Set up; the helper attaches to it when its tab starts.
- The built app is walked from the data of 2.1.2 and of the beta before (tests/e2e/update-flow.spec.ts) in the Test
  and Windows build jobs. The specs of the old pages are deleted and the Snap job's time limits are lower for it.

After the recheck:

- The sessions that ran come back with no window asking, from any earlier version. The guide, the README and the
  app's own help said an update from 2.1.2 or an older beta asks once; they say now that it does not.
- A config that cannot start says what is wrong with it, by the check the door itself uses, and no window opens for
  its machine. A set-up belongs to its machine, not to the page: Back keeps what it was doing, and Stop works while
  nothing has been written there.
- The door that ended a left session from the old machines page is gone with the page; the ender keeps the one kill
  line the app still uses.
- The notice on refreshed session colours comes at the first start that shows no update pages.

The drawing's "The update did not finish" case is not built, because the version that starts after a stopped update
offers it again by itself:

- Windows: the app starts Setup and exits (src/main/ipc/update-handlers.ts:589 and :598). A Setup that was
  cancelled or failed leaves the old program, whose next start checks for an update as its bottom bar mounts and
  every 30 minutes (src/renderer/components/BottomBar.tsx:299-320). The saved tabs carry that version's own mark,
  which is not newer than it, so they are offered as after any other start.
- macOS: the disk image is opened and the app exits (update-handlers.ts:578 and :598). An app not dragged in is the
  old one, and it offers the update again the same way.
- Linux: only an AppImage is built (package.json linux target; .github/workflows/release.yml:1551-1552). The new
  image is in place before the app exits (src/main/github-update.ts prepareLinuxAppImageUpdate), so a later start
  runs the new file; a failure to put it there or to launch it keeps the app open and says so.

ADR-009 note: no new IPC channel, and one request less: the pages' answer door takes "the pages were passed" alone
and refuses anything else. A password or passphrase typed on a row goes to ssh for that attempt and is not kept. A refused add now returns its kind of failure, and an unsupported machine's system
and processor, which reach a public issue address only as known words. The renderer opens that address with the
existing open-external call. Sign-ins, the delete of old logs and the helper's install run through the paths that
were there. The adversarial pass is the one before the release candidate, over the whole release.

### Lines for the beta.45 entry

What is new:
- After an update: what is new, on one page, then your sessions, which open again by themselves.
- Remote sessions from an older version set up their machine in one press.

Changed in this lane already: app-knowledge (the pages after an update, a machine that is not set up, the Codex
question that is no longer asked), the Feature Guide tip and the remote-sessions tip, README and
docs/USER_GUIDE.md. Public issues 906 and 908 are mended by the first pass, so no known-issues entry is added.

Left for later: the changelog entry and the version number, which belong to the beta.45 branch; the app's new name.
