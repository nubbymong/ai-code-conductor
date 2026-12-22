## 2026-12-21 -- MACP41 stage 8: the Machines page says what each machine is missing (a Setup section in its bar, a count on its card) (2.1.3-beta.42, #814, #813)

Built on feat/b42-machine-setup-rows (from aa46b37ea, the beta.42 aggregate). Stage 8 of 10 of "image paste and Snap into a tab on
any added machine", the second of the three stages of #814 ("guide the user through what a remote machine needs"). Stage 7 kept the
readings; this stage draws them: the design's section 8, stage 8, and the approved mockup "Machine setup and Left running" v1, its
section 3. NOT in this stage: the tab notice and its Open Machines button (stage 9), Left running and the card states (REACH41 PR 7),
shared words for local and remote tabs (stage 10), pictures, the helper. The helper's version is not changed and no probe script is
changed.

### What was built

- A remote machine whose last Check read something as missing leads its bar with **Setup** (after the Remove question and the Needs
  Check line, which stay on top): a heading with the count, then one row for each missing setting in the bar's own row shape (72 px
  label, then the value). The label says what the setting is for. The value is its state (what the Check read, in the machine's terms),
  one action, and then the exact place on that machine as a path in that system's own words, the last step strong, with a quiet lead
  line where the place applies only at a time ("After a restart", "On a GNOME desktop"). Warning tone for a state that stops the ability
  outright (the table's `without: breaks`), plain for one that only narrows it. The warning rows come first.
- The action is **Check again**: the page's one existing Check of that machine (`remote.check(did)`), which changes no setting on the
  machine (a Check may still put this build's helper on it and sweep earlier copies, as the card's own Check does, so "changes nothing"
  would overclaim; review of stage 8, NIT 5); its label reads Checking while the Check runs, and every row's button is shut for that time. Where a row's place is a
  command, the action is **Copy command**, which puts exactly that text from the words table on the clipboard and says Copied
  (Not copied where the clipboard refuses, its own word, not the "No answer" of a machine that did not answer). No row of the shipped table has a command as its place (see "What each row says"), so
  Copy command is built and tested but never drawn today.
- One quiet line, **Works**, names what works: the settings that read fine, and what that Check found working (a machine that
  answers, signs in by key, keeps its sessions, has the assistant found, has a container engine running). It is drawn only inside Setup.
- The card of such a machine says **N to set up** (the same button as the accounts count, `AccountsCount`), above its stamps. It opens
  that machine's bar and puts the focus on the Setup heading; a second press with the bar already open puts the focus there again.
- A machine with nothing missing, or nothing read, has no Setup section, no count and nothing else drawn. **This computer draws none**
  (see "This computer").
- After a Check that finds a setting fixed, its row goes, the count goes down with it, and its name moves to Works; the last row going
  takes the section and the count with it.

### What each row says, and when (rows only from the lane's setup table, 33 rows, by their `page` field)

The table is `SETUP_TABLE` in `src/shared/machine-setup-rows.ts` (system, ability, page, and for a drawn row its words entry and its
reading). A one-off comparison against `setup-table.json` (system, ability, page and the without field of every drawn row, all 33 rows in
order) passed and was deleted. The words are `MACHINE_SETUP_WORDS` in `src/shared/machine-reason-words.ts` (a new table; the two actions
and the Copied word are in the existing tables); the page's own words (Setup, Works, N to set up) are in `machines/words.ts`.

- `reading`, read as missing: a row. Mac Image paste (reading: desktop; Snap shares it, so one row; warning): "Nobody signed in", places
  "Mac's own screen > Sign in" and, after "After a restart", "System Settings > Users & Groups > Automatically log in as" (its hover:
  not with FileVault on, on a managed Mac, or with an Apple Account password). Mac Stay awake (sleep; plain): "Sleeps when idle" (never a time:
  see "The sleep time"), "System Settings > Energy > Prevent automatic sleeping when the display is off" and, after "On a laptop",
  "System Settings > Battery > Options" (the switch's own name, "Prevent automatic sleeping on power adapter when the display is off",
  is 67 characters, over the page's 60-character line rule, so it is that place's hover; the Energy pane is a desktop Mac's, and the
  record cannot tell a laptop from a desktop, so both places are drawn). Windows Connect (ssh start;
  warning): "Does not start itself", "Services > OpenSSH SSH Server > Startup type > Automatic". Windows Stay awake (sleep; plain):
  "Sleeps when idle" or "Sleeps after 10 min", "Settings > System > Power & battery > Screen, sleep, & hibernate timeouts > Make my device sleep after". Linux Stay
  awake (sleep; plain): "Idle action on" or "Idle action: 30 min" (logind's own term, no verb: see "What is NOT shown"),
  "/etc/systemd/logind.conf > IdleAction=ignore", then, after "On a GNOME desktop", "Power > Power Saving Options > Automatic Suspend".
- `reading`, read as met: no row, a name in Works: Mac and Windows Stay awake as "No idle sleep" (what was read: the Check read the sleep
  setting, not that the machine stays awake), Mac Image paste ("Image paste", hover "Image paste and Snap"), Windows Connect.
- `already`: a name in Works where the machine's own record says it works, and never a row. Status line and hooks (Mac and Windows: the Check found
  the assistant, so a Windows PC whose Check passed with no Claude Code found is not named, as a Mac in that state is not), Session kept (Windows: its card says kept; Linux: its card has no line against it),
  Containers (the tools reading shows Docker, Podman or Docker Desktop installed and running).
- `failure-words`: named in Works while it works (Connect on a Mac while the machine answers; Connect with a key on a Windows PC that
  signs in by key and answers), otherwise only the built refusal words, which are stage 9's.
- `wait` (Linux Connect), `never` and `none`: never drawn. NOT READ draws nothing at all: no row, no name, no count.
- The sleep time: the row says only what was read. On a Windows PC, where the Check kept the seconds (stage 7's `sleepSeconds`, whole
  minutes or hours or seconds as `sleepTimeText` says them) it says "Sleeps after N min", else "Sleeps when idle". On a Linux machine
  it says "Idle action: N min" or "Idle action on". On a Mac it always says "Sleeps when idle". A Mac's row never says a time (review of stage 8, MINOR 1): pmset's `sleep` is the system's idle timer, which macOS keeps
  at 1 minute while the display decides when the Mac sleeps, so its number is not when the Mac sleeps. This takes the time off the
  approved mockup's Mac row ("Sleeps after 10 min"): the owner's rule that a row says only what was read wins; the record still keeps
  the number (stage 7), so a later stage that reads the display's own timer too could show the larger of the two. It never says what
  happens to a session on a machine that sleeps: that is NOT SHOWN.
- Nothing a machine printed is on the page: the model is built from three states per reading, one bounded number, a few flags of the
  record, and the words table. No user name, address or machine text reaches a row, a name or a command.

### What is NOT shown (and named limits)

- What happens to a session when a machine sleeps (the table marks it NOT SHOWN for Stay awake): no row says it.
- A Linux machine whose idle action powers it off reads as missing like one that suspends (the view carries one state, as stage 7 keeps
  it), so its row names logind's own term and no verb: "Idle action on" and, with a time, "Idle action: 30 min" (the same words either
  way; review of stage 8, MINOR 2). The place it names (IdleAction=ignore) mends both.
- A Linux machine with a desktop session, a container and a WSL distribution read sleep as NOT READ (stage 7), so they draw nothing. A
  desktop started by startx keeps logind Type tty, so it reads as no desktop and `ignore` can read fine there while that desktop's own
  power manager suspends the machine. The page never says a Linux machine stays awake (a Linux sleep that reads fine means there is
  nothing to show, and Works is drawn only inside Setup), so the page makes no claim there. No new read was added (ruling).
- A Mac's and a Windows PC's sleep readings are of the adapter's and the plugged-in setting; a laptop's battery setting is not read.
  "No idle sleep" in Works says so in its hover ("The value for when it is plugged in"), for both.
- The Windows Status line and hooks name has no signal in the record of its own: it rests on the Check having found the assistant, as a
  Mac's does (review of stage 8, NIT 4).
- A machine that does not answer keeps the rows of its last Check (a sleeping machine is the likeliest reason it is out), and Works
  names nothing that needs it to answer.
  Since the merge with REACH41 PR 7 (22 Dec) this holds where only the owner of the tries says so (the machine is out, or stopped at
  Needs Check, while its record still says checked and reachable), and for the names that come from a reading (Image paste, Connect);
  a setting that read fine (No idle sleep) is named either way.

### This computer, and remote against local

By the design (section 8 and the mockup's section 3.3 and 5) This computer's card and bar draw no Setup rows, and none were built. The
remote Check reads these settings on the machine through ssh; this app does not read the same settings about the PC it runs on (no
`pmset`, `powercfg`, `launchctl` or logind reading in the main process), so there is no local rule to share and no rule is shared. The
difference is one of coverage: a remote machine shows its Stay awake row, This computer does not. It is a finding, not built.

### Done otherwise than the mockup

- One action for each row (Check again, or Copy command), as the design says, so a command row has no Check again of its own; the
  machine's own Check button and the Last seen row in its bar stay.
- Setup follows the Remove question and the Needs Check line, which stay first (urgent states); in every other case it leads.
- The card's count sits above the stamps in the card's second row (a tile has room for one, not both side by side).
- The Works line separates its names with a small dot drawn as a shape, not a character, so a reader hears a comma.

### ADR-009 note (the adversarial pass is held for the release candidate; this lists what it must attack)

What the page sends, copies and receives, and what changed:

- It sends nothing new. Check again calls the page's existing `check(did)` (the Check of ADR-009's path: the IPC channel
  `MACHINES_REMOTE_CHECK`, one request with the machine's id, as the card's own Check button does). It adds no request and no argument.
- It copies one thing: the `command` string of a words-table entry (`MACHINE_SETUP_WORDS`), through `navigator.clipboard.writeText` in
  the renderer. No shipped entry has one today. Nothing a machine printed, no reading, name, address or user reaches a command, and
  the page never runs one. A test with a command in the table shows the copy is exactly its text, with a record full of other words.
- It changes no IPC channel, no preload and no probe script. One new field rides the existing `MACHINES_REMOTE_STATE` payload: each
  `RemoteMachineView` carries `setup` (its system, its own system's readings as fine, missing or not read, and the sleep seconds
  beside a missing sleep), built by `setupViewOf` from the record's field, which `readSetup` already limited to the three states and a
  whole number of seconds up to a year. Nothing the machine printed is in it (the stage 7 tests that said "the view holds none" now say
  what the view holds, and that the log line holds no number).
- The renderer reads that field strictly: a state it does not know reads as not read, a time outside one second to a year is dropped, and
  a system it does not know has no rows. All words are the table's.

### Tests, red first

Four commits of tests alone (957b10c2f the model, a9c7b8c66 the view, 5458fafdf the section, 28f79d58e Copy command through the page)
before the code (b71ef58fc the model, the words and the view; 88c36a053 the section and the count; fba4e1825 a dead guard removed after
a mutation survived). Then the records.

- One test for each page kind (reading missing, reading met, already, failure-words, wait, never, none, NOT READ), the count equal to
  the rows, a row going after a Check that finds it fixed, Check again calling the existing Check once with the machine's id and nothing
  else, the sleep saying minutes only when read (with junk numbers), Copy command's exact text, a machine with nothing missing drawing
  nothing, This computer drawing none, the words walker over the Setup section of each system, the words table's own rule (names and
  states at most four words, steps at most 60 characters, no full stop, frozen), the contrast of every colour the new words use against
  the bar and the card in both themes (at least 4.5 to 1), no colour written in, every action a button the keyboard reaches, the bar's
  352 px and the one-column page under 600 px.
- Mutants, each red under the tests: not read read as missing, the count one too many, minutes said without being read, a wait row
  given a need, Connect named while the machine does not answer, warning rows not first, another system's reading kept, Check again
  calling the Check twice, Copy command adding the machine's name, the count not drawn on the card, the section drawn with nothing
  missing, the view carrying nothing. One mutant survived (a guard the caller already makes); the guard was removed.
- Not run on this PC, by rule: the app, Electron, an e2e spec, the helper, a probe script. Not verified with eyes: jsdom has no layout,
  so "nothing clips" is shown by what draws the text (no truncating, no hidden overflow, a column that may shrink), not by a screenshot.

### Surfaces

Changelog (a beta.42 line and CHANGELOG.md), the Feature Guide (a paragraph in the Machines knowledge section, "What a machine needs",
and a highlight on the Machines card; the feature map links the paragraph), the feature map (a new `machines` layer with the Setup
feature and the three hovers its scan reads; the knowledge-section ceiling falls from 21 to 20). No tip: the count is on the card and
the section leads the bar, so a user finds it alone. No known-issues entry: the limits above are named in the guide paragraph, and none
has a workaround other than the row's own place.

### Review of stage 8: what the fix round changed

An independent review of the nine commits found three MINOR and four NIT points. Each was closed with a red test first, then the fix, in
its own pair of commits (the last of them a test alone, shown by mutants).

- A Mac's Stay awake row says "Sleeps when idle" and never a time (pmset's sleep is the system idle timer, kept at 1 minute while the
  display decides when the Mac sleeps). This takes the time off the approved mockup's Mac row; the rule that a row says only what was
  read decided it. A Windows PC keeps "Sleeps after 10 min".
- A Linux row says "Idle action on", or "Idle action: 30 min" (logind's own term, no verb, the same words with and without a time and
  within four words), because the Check reads an idle action that suspends and one that powers off as the same state.
- A Mac laptop's place (System Settings, Battery, Options) is a second drawn place, "On a laptop", and the guide paragraph names it;
  "No idle sleep" in Works says in its hover that it is the plugged-in value (Mac and Windows).
- Windows Status line and hooks is named in Works only where the Check found the assistant, as on a Mac; the rule only it used is gone.
- Public text says Check again runs that machine's Check again and changes no setting there (a Check may put this build's helper on the
  machine): the changelog, the guide paragraph, the guided tour, this fragment and the section's comment, read by one test.
- The "machine answered" guard of each rule of Works is shown by six mutants, each red. The screen test's red-first assertion "no
  overflow-hidden anywhere above the text" had been narrowed to "up to the section" in the feat commit (the bar's body is a scroll
  container); that is now said in the test commit's message.
- The screen reader's joiners are in the page's words table, a refused copy says Not copied (a new renderer-only reason word), steps
  before the last do not wrap inside themselves, and the count's accessible name starts with "Setup:".

No IPC channel, preload or probe script changed in this round either.

### Open for stage 9

The tab notice and its Open Machines button, and the failure words that name a setting (Connect, Connect with a key) when a start is
refused: the page names them in Works only while they work.
