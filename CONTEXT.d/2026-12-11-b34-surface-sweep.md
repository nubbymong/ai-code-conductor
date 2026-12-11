## 2026-12-11 -- beta.34 lane SWP34: the user-facing surface sweep and the VM check's findings

Lane SWP34 (branch docs/b34-surface-sweep, base 62cac7e48 = the beta.34 aggregate at its version
commit). The AGENTS.md "User-facing surface sweep" before 2.1.3-beta.34, walked for every merged
lane (S22, FT, S212, NS, S24, SA, TK, FL, MB, AC, RS, ND, FL2, DRL, UH), plus the four findings of
the Opus functional check of the installed candidate on the test VM. Lane DS (Discord release
notices) is not in this base and adds no app surface; its changelog line is its own.

### The sweep list, surface by surface

- src/renderer/changelog.ts + CHANGELOG.md (CI-guarded): the 2.1.3-beta.34 entry had no
  highlights and no warnings. Now it has highlights (Memory, the one Restart, the notice after an
  update, the session name, the Froze toast, Ask Conductor's band) and five warnings (the one
  Restart: pill and menu gone, every press asks; an SSH tab closed at its password prompt can hold
  the window about 5 s; the Switch account list and its Sign in; beta.33's other warnings in one
  line; the way back to beta.33). Two lines the lanes left for the cut are in: Ask Conductor with
  mods (lane AC) as a feature, and the installer asking every app copy to close (lane FL, its
  fragment's own sentence) as a fix. The entry's date stays 2026-12-10: the cut sets it.
- The update screen (src/renderer/onboarding/WhatsNewV2Step.tsx, VM finding 1, MAJOR): five lines
  tagged 2.1.3-beta.34, upgrade only: A Memory page (needs Claude Code), Freezes are recorded
  (worded "on a beta", as a stable build shows no Froze toast), One Restart, A notice after an
  update, Tab name, session name (needs Claude Code). The frozen tag table and the upgrade tests
  take them; a new test shows they reach an upgrade from beta.33, nobody on an earlier build, and
  no fresh install.
- src/shared/app-knowledge.ts (Feature Guide and Ask Conductor): freeze tracking (a Troubleshooting
  entry "A freeze": freezes.jsonl beside app.log, the 2 s and 5 s rules, the Froze toast with Copy
  report, Services Advanced Freezes today, a sleep is no freeze, a stable build shows nothing, the
  stack label's reason) and a pointer from the Services entry; the status line says there is no
  separate update pill or Restart menu and where Pick a conversation went (the caret in the header
  of the other assistant's session). Known issues with their live workaround: Switch account lists
  one machine's accounts (Other accounts); its Sign in leaves the dialog open (close it); an SSH
  tab on the usual SSH path closed at its password prompt can hold the window about 5 s (it ends by
  itself; fix planned, VM finding 2). Already there from the lanes, checked against each fragment:
  the Memory page, session name sync and /rename, the restore notice and Start the rest, Ask
  Conductor's band and panes, the MCP Relaunch, How it works, Leave running / End session, the
  one Restart and its warning, Tokenomics on this computer only.
- src/renderer/tips-library.ts: four new tips (the freeze report, the notice after an update, the
  session name, Ask Conductor's band; the last two carry the Claude Code mark, and the mark test's
  list takes them), and the Services tip says Relaunch. Nothing to delete: the one Restart tip
  (tip.restart-on-machine) and the Memory tips were already rewritten by their lanes, and no tip
  names the old Restart menu or the update pill.
- The guided tour and the Feature Guide cards (src/renderer/training-steps.ts) and the onboarding
  pages: the second assistant's card and its showcase page and introduction page named a Restart
  menu with "Restart and pick a conversation"; they now say Pick a conversation on the caret in
  the session header. The Session Configuration card (both variants) gains the one Restart and
  the notice after an update (and /rename for Claude Code). The Settings card's Services line
  says Advanced lists today's freezes. The Memory card was already the tree (lane MB). The guided
  tour itself (components/GuidedTour.tsx) needs nothing: it names the left rail's pages, Memory
  included, and no Restart, update pill or freeze.
- README.md and docs/USER_GUIDE.md: Tokenomics no longer lists SSH sessions as Not recorded and
  says it counts This computer only (lane TK's open point); the Restart menu paragraphs are the one
  Restart (its warning, Tell session, an update first, Reconnect, Restart without update, the
  Codex install-step caveat as the known issue words it); Pick a conversation on the caret; Ask
  Conductor's band and panes (README); the freeze record and Services' Relaunch; /rename. README:50
  was the Tokenomics paragraph. The sidebar screenshot is NOT replaced and not invented: the
  existing owed marker is extended to say it is still owed to the owner at the beta.34 sweep.
- PRIVACY.md, SECURITY.md, CONTRIBUTING.md: nothing needed. No privacy-relevant change: freezes.jsonl
  stays on the computer, in the logs folder, sent nowhere (FT fragment); no new outbound call is
  added by this lane.

### The other VM findings

- Finding 3 (NIT): the freeze record's stack label said "off (a stable build)" for a test run. The
  watchdog state now keeps why it did not start (a stable build, a test run, no shared memory, the
  worker did not start); the record says "off (<reason>)", and "off (not started)" before any
  start. src/main/freeze-watchdog.ts, src/main/freeze-record.ts; tests in freeze-watchdog.test.ts
  and freeze-record.test.ts, red under a mutant that writes the old label for every reason.
- Finding 4 (NIT): src/renderer/components/memory/memory-tree.ts sizeText shows bytes under 1 KB
  ("44 B"); test in memory-tree.test.ts, red when the early return is removed. The index meter's
  "x.x / 25 KB" figure (MemoryTree.tsx) is left as it is: it is a fraction of 25 KB, not a size.
- Finding 2 (MINOR): closing an SSH tab at its password prompt holds the main thread about 5 s
  (pty:kill, killPty, ptyProcess.kill in src/main/pty-manager.ts, the SSH statusline blast radius).
  Not fixed here: the file is outside this lane. The changelog warning and the known issue say it
  ends by itself. The fix (end the tab's child process tree before the ConPTY close, or close off
  the main thread) is for a lane that owns pty-manager.ts, with the live SSH matrix.

### Tests changed

beta34-release-copy.test.ts (new, 26 cases; no word of the second assistant in it, for the WP1
gate), upgrade-flow.test.ts and whatsnew-showcase.test.tsx (the five lines, their tags, the beta.34
case), tips-provider-mark.test.tsx (the two marked tips), beta26-release-copy.test.ts (its README
pin followed the new Restart sentence), beta33-release-copy.test.ts (its package version check was
red on the lane base, because the cut had already moved package.json to beta.34; it now lets
beta.34 through).

### For the ADR-009 pass before stable (planning #320)

Betas skip the pass. Nothing on the ADR-009 list is touched: no IPC or preload channel, no MCP
server code, no PTY argv, no credential or keychain code, no updater path, no webPreferences, no
dependency. The only main-process code is the freeze watchdog's state value (a string naming why it
did not start) and the record's label built from it; nothing in the SSH statusline blast radius.

### Open points

- The sidebar screenshot (README.md, docs/screenshots/shot-sidebar.png) is owed by the owner.
- The 2.1.3-beta.34 entry's date is for the cut to set.
- Finding 2's fix, above.
- A freeze tip and What's New line must say "on a beta" while a stable build shows no Froze toast:
  there is no per-channel tip or What's New field; add one if stable should not see them.
